import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { GET } from "../src/app/api/ai-config/route";
import { POST } from "../src/app/api/assistant/route";
import { AUTO_MODEL, FALLBACK_MODELS, PROVIDERS } from "../src/lib/ai-models";
import { autoPlan, recordTiming, type AITask } from "../src/lib/ai-routing";
import { callWithFallback, AllProvidersFailedError, resetModelCooldowns } from "../src/lib/ai-orchestrator";
import { getSnapshot, setCloudflareField } from "../src/lib/api-keys";
import { MANAGED_CLOUDFLARE } from "../src/lib/cloudflare";
import { lines } from "../src/lib/ai-stream";

async function main() {
  const allowed = PROVIDERS.map(provider => ({ provider, apiKey: "fixture" }));
  const first = (task: AITask) => autoPlan(task, allowed, () => false, 1000)[0];
  assert.equal(first("chat").models[0], "openai/gpt-oss-20b");
  assert.equal(first("cv").provider, "groq");
  assert.equal(first("interview").provider, "groq");
  assert.equal(first("letter").provider, "groq");
  assert.equal(first("ats").provider, "groq");
  assert.equal(first("translation").provider, "groq");
  assert.equal(first("scan").provider, "google");
  recordTiming("chat", first("chat").models[0], 30000, 19000);
  assert.equal(first("chat").provider, "google");
  assert.equal(first("interview").provider, "groq");
  assert.equal(autoPlan("cv", allowed, m => FALLBACK_MODELS.groq.includes(m), 500)[0].provider, "nvidia");
  assert.equal(autoPlan("cv", allowed, () => false, 25000)[0].provider, "nvidia", "too long for Groq");
  resetModelCooldowns();

  const account = "a".repeat(32);
  setCloudflareField("account", account);
  assert.equal(getSnapshot().cloudflare, undefined);
  setCloudflareField("token", "fixture-token");
  const key = getSnapshot().cloudflare;
  assert.equal(key, account + ":fixture-token");
  setCloudflareField("account", "");
  assert.equal(getSnapshot().cloudflare, undefined);

  const calls: string[] = [];
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), "https://api.cloudflare.com/client/v4/accounts/" + account + "/ai/v1/chat/completions");
    const payload = JSON.parse(String(init?.body));
    calls.push(payload.model);
    assert.ok(FALLBACK_MODELS.cloudflare.includes(payload.model));
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer fixture-token");
    assert.doesNotMatch(String(init?.body), /fixture-token/);
    if (payload.stream) {
      assert.equal(payload.response_format, undefined);
      assert.match(payload.messages[0].content, /directly as plain text/);
      const event = JSON.stringify({choices: [{ delta: { content: 'Bonjour\n- Poste "Java"' } }]});
      return new Response("data: " + event + "\n\ndata: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
    }
    assert.equal(payload.response_format.type, "json_object");
    return Response.json({ choices: [{ message: { content: { fields: ["Bonjour"] } } }] });
  };
  const opts = { provider: "cloudflare", apiKey: key, model: AUTO_MODEL };
  const response = await POST(new NextRequest("http://localhost/api/assistant", {
    method: "POST", headers: { Accept: "application/x-ndjson" },
    body: JSON.stringify({ ...opts, locale: "fr", prompt: "Salut", mode: "chat", option: "short",
      tone: "professional", document: "", job: "", fields: [], history: [] }),
  }));
  const events = [];
  for await (const line of lines(response.body!)) events.push(JSON.parse(line));
  assert.equal(events[0].attempt, FALLBACK_MODELS.cloudflare[0]);
  assert.equal(events[1].preview, 'Bonjour\n- Poste "Java"');
  assert.equal(events.at(-1).body.answer, events[1].preview);
  assert.equal(events.at(-1).body.model, FALLBACK_MODELS.cloudflare[0]);
  assert.equal(events.at(-1).body.provider, "cloudflare");

  process.env.KOMPYLE_CF_ACCOUNT_ID = account;
  process.env.KOMPYLE_CF_API_TOKEN = "fixture-token";
  assert.deepEqual(await GET().json(), { cloudflare: true });
  const result = await callWithFallback("sys", "user", { ...opts, apiKey: MANAGED_CLOUDFLARE, task: "cv" });
  assert.equal(result.model, FALLBACK_MODELS.cloudflare[0]);
  assert.deepEqual(JSON.parse(result.text), { fields: ["Bonjour"] });
  delete process.env.KOMPYLE_CF_API_TOKEN;
  assert.deepEqual(await GET().json(), { cloudflare: false });
  for (const invalid of [
    { ...opts, apiKey: "../bad:token" }, { ...opts, apiKey: MANAGED_CLOUDFLARE },
    { ...opts, provider: "openai" }, { ...opts, provider: "anthropic" },
    { ...opts, provider: "openrouter", model: "paid/model" },
    { ...opts, model: FALLBACK_MODELS.groq[0] },
  ]) await assert.rejects(callWithFallback("sys", "user", invalid), AllProvidersFailedError);
  assert.equal(calls.length, 2);

  resetModelCooldowns();
  const hosts: string[] = [];
  globalThis.fetch = async (url, init) => {
    const host = new URL(String(url)).hostname;
    hosts.push(host);
    if (host === "api.groq.com") return Response.json({}, { status: 401 });
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer fixture-token");
    return Response.json({ choices: [{message: {content: "{}"}}] });
  };
  const routed = await callWithFallback("sys", "usr", { provider: "groq", apiKey: "other", model: AUTO_MODEL, task: "chat",
    backups: [{ provider: "cloudflare", apiKey: key! }] });
  assert.deepEqual(hosts, ["api.groq.com", "api.cloudflare.com"]);
  assert.equal(routed.provider, "cloudflare");
  resetModelCooldowns();
  let attempt = 0;
  globalThis.fetch = async () => Response.json({ choices: [{ message: { content: ++attempt === 1 ? "{}" : JSON.stringify({ answer: "Valid" }) } }] });
  const validated = await callWithFallback("sys", "user", { ...opts, task: "chat",
    accepts: raw => !!JSON.parse(raw).answer });
  assert.equal(attempt, 2);
  assert.equal(validated.model, FALLBACK_MODELS.cloudflare[1]);
  assert.equal(validated.failures.length, 1);
  assert.equal(validated.failures[0].reason, "malformed");
  resetModelCooldowns();
  let tries = 0;
  globalThis.fetch = async () => {
    const first = ++tries === 1;
    const event = JSON.stringify({ choices: [{ delta: { content: first ? "Début interrompu" : "Réponse complète" } }] });
    return new Response("data: " + event + "\n\n" + (first ? "" : "data: [DONE]\n\n"),
      { headers: { "Content-Type": "text/event-stream" } });
  };
  const previews: string[] = [];
  const recovered = await callWithFallback("sys", "user", { ...opts, task: "chat", plainChatSystem: "plain",
    onText: text => previews.push(text && JSON.parse(text).answer) });
  assert.deepEqual(previews, ["Début interrompu", "", "Réponse complète"]);
  assert.equal(recovered.failures[0].reason, "malformed");
  assert.equal(JSON.parse(recovered.text).answer, "Réponse complète");
  console.log("Auto routing, consent boundaries and Workers AI checks passed.");
}

void main();
