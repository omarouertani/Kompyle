/**
 * Vérifie la logique de secours de `callWithFallback` avec un `fetch` simulé
 * (aucun appel réseau, aucune clé réelle) :
 *  1. secours entre modèles du même provider ;
 *  2. arrêt sur erreur de clé ;
 *  3. PAS de bascule vers un autre provider sans `backups` ;
 *  4. bascule vers une autre clé gratuite quand `backups` est fourni ;
 *  5. relance de correction sur le provider de secours qui a répondu ;
 *  6. un modèle retiré est tenté en dernier au prochain appel (pause) ;
 *  7. réponses coupées, trop longues ou lentes.
 *
 *   npx tsx scripts/check-ai-fallback.ts
 */
import assert from "node:assert/strict";
import { ProviderHttpError } from "../src/lib/ai-providers";
import { AllProvidersFailedError, callWithFallback, classifyFailure, resetModelCooldowns } from "../src/lib/ai-orchestrator";
import { primaryFailure } from "../src/lib/api-error";
import { currentModel, FALLBACK_MODELS, MODELS_BY_PROVIDER, providerForModel } from "../src/lib/ai-models";

type Behaviour = (model: string) => { status: number; body: unknown };
const calls: string[] = [];
let behaviours: Record<string, Behaviour> = {};

const ok = (text: string) => ({ status: 200, body: { choices: [{ message: { content: text } }], candidates: [{ content: { parts: [{ text }] } }] } });

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input);
  const host = new URL(url).host;
  const provider = host.includes("googleapis") ? "google" : host.includes("groq") ? "groq" : host.includes("openrouter") ? "openrouter" : "nvidia";
  const model = provider === "google" ? decodeURIComponent(url.split("/models/")[1].split(":")[0]) : JSON.parse(String(init?.body)).model;
  calls.push(`${provider}/${model}`);
  const r = (behaviours[provider] ?? (() => ok("{}")))(model);
  return new Response(JSON.stringify(r.body), { status: r.status, headers: { "Content-Type": "application/json" } });
}) as typeof fetch;

const SYS = "sys";
const USR = "usr";

type Chunk = [text: string, stop?: string];
interface Sent { model: string; body: Record<string, unknown>; prompt: string }

/** Streams `reply(n)` for the nth call, in the provider's own format. */
function streamWith(reply: (n: number, sent: Sent) => Chunk[] | Response) {
  const sent: Sent[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const google = url.includes("googleapis");
    const body = JSON.parse(String(init?.body));
    sent.push({ body, model: google ? url.split("/models/")[1].split(":")[0] : body.model,
      prompt: google ? body.contents[0].parts[0].text : body.messages[1].content });
    const answer = reply(sent.length, sent.at(-1)!);
    if (answer instanceof Response) return answer;
    const events = answer.map(([text, stop]) => "data: " + JSON.stringify(google
      ? { candidates: [{ content: { parts: [{ text }] }, finishReason: stop }] }
      : { choices: [{ delta: { content: text }, finish_reason: stop ?? null }] }) + "\n\n");
    return new Response(events.join(""), { headers: { "Content-Type": "text/event-stream" } });
  }) as typeof fetch;
  return sent;
}

/** Cut, refused or oversized replies. */
async function checkCutReplies() {
  const start = "Voici trois conseils pour bien préparer votre entretien avec cette entreprise. Le premier est de reli";
  const chat = (provider: string, model: string, previews: string[] = []) => ({ provider, model, task: "chat" as const,
    apiKey: provider === "cloudflare" ? "a".repeat(32) + ":t" : "k", plainChatSystem: "plain",
    onText: (text: string) => { previews.push(text && JSON.parse(text).answer); } });

  for (const [provider, limit, stop] of [["google", "MAX_TOKENS", "STOP"], ["groq", "length", "stop"], ["openrouter", "length", "stop"], ["nvidia", "length", "stop"], ["cloudflare", "length", "stop"]] as const) {
    resetModelCooldowns();
    const previews: string[] = [];
    const sent = streamWith(n => n === 1 ? [[start, limit]] : [["relire l’offre.", stop]]);
    const model = MODELS_BY_PROVIDER[provider][0].model;
    const r = await callWithFallback(SYS, USR, chat(provider, model, previews));
    assert.equal(JSON.parse(r.text).answer, start.replace(/reli$/, "relire l’offre."), provider);
    assert.equal(r.truncated, undefined);
    assert.deepEqual(sent.map(s => s.model), [model, model], "la suite vient du même modèle");
    assert.ok(sent[1].prompt.includes("Le premier est de "));
    assert.ok(!previews.includes(""), "le texte affiché n'est jamais effacé");
    assert.ok(!JSON.stringify(sent[0].body).includes("json"), "conversation en texte simple");
  }
  // Workers AI says "stop" at its limit. Only the token count, sent afterwards, tells.
  resetModelCooldowns();
  const event = (value: unknown) => "data: " + JSON.stringify(value) + "\n\n";
  const silentCut = streamWith((n, s) => n > 1 ? [["relire l’offre.", "stop"]] : new Response(
    event({ choices: [{ delta: { content: start } }], usage: { completion_tokens: 1 } })
    + event({ choices: [{ delta: {}, finish_reason: "stop" }], usage: { completion_tokens: 0 } })
    + event({ choices: [{ delta: {}, finish_reason: "stop" }], usage: { completion_tokens: s.body.max_tokens } })
    + "data: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } }));
  const resumed = await callWithFallback(SYS, USR, chat("cloudflare", MODELS_BY_PROVIDER.cloudflare[0].model));
  assert.match(JSON.parse(resumed.text).answer, /relire l’offre\.$/);
  assert.equal(silentCut.length, 2);
  // Dropped stream (no end marker), then the provider refuses the continuation.
  resetModelCooldowns();
  streamWith(n => n === 1 ? [[start]] : new Response("{}", { status: 429 }));
  const partial = await callWithFallback(SYS, USR, chat("groq", "openai/gpt-oss-120b"));
  assert.equal(partial.truncated, true);
  assert.ok(start.startsWith(JSON.parse(partial.text).answer.trimEnd()));
  // A model that is always cut stops after three continuations.
  resetModelCooldowns();
  const endless = streamWith(n => [[n + " " + start + " ", "length"]]);
  assert.equal((await callWithFallback(SYS, USR, chat("groq", "openai/gpt-oss-120b"))).truncated, true);
  assert.equal(endless.length, 4);
  // A filtered answer is replaced, not continued.
  resetModelCooldowns();
  const filtered = streamWith(n => n === 1 ? [[start, "SAFETY"]] : [["Autre réponse.", "STOP"]]);
  await callWithFallback(SYS, USR, chat("google", "gemini-3.8-flash"));
  assert.notEqual(filtered[1].model, filtered[0].model);
  assert.equal(filtered[1].prompt, USR);
  // Reasoning printed inside the answer is hidden.
  resetModelCooldowns();
  const shown: string[] = [];
  streamWith(() => [["<think>secret"], [" plan</think>"], ["Bonjour.", "stop"]]);
  assert.equal(JSON.parse((await callWithFallback(SYS, USR, chat("nvidia", "z-ai/glm-5.3-flash", shown))).text).answer, "Bonjour.");
  assert.deepEqual(shown, ["Bonjour."]);
  console.log("✓ réponse coupée : texte gardé et suite demandée");

  // A cut document is never accepted: next model.
  resetModelCooldowns();
  let documents = 0;
  globalThis.fetch = async () => Response.json({ choices: [{ message: { content: "{}" }, finish_reason: ++documents === 1 ? "length" : "stop" }] });
  assert.equal((await callWithFallback(SYS, USR, { provider: "groq", apiKey: "k" })).failures[0].reason, "malformed");
  assert.equal(documents, 2);
  console.log("✓ document coupé refusé");

  // Fast settings, repeated without them when a model rejects them.
  resetModelCooldowns();
  const tuned = streamWith(() => [["Bonjour.", "stop"]]);
  await callWithFallback(SYS, USR, chat("groq", "openai/gpt-oss-120b"));
  await callWithFallback(SYS, USR, chat("google", "gemini-3.8-flash"));
  assert.equal(tuned[0].body.reasoning_effort, "low");
  assert.ok(Number(tuned[0].body.max_completion_tokens) >= 2048);
  assert.deepEqual((tuned[1].body.generationConfig as Record<string, unknown>).thinkingConfig, { thinkingLevel: "low" });
  for (const [provider, model] of [["groq", "openai/gpt-oss-120b"], ["google", "gemini-3.8-flash"]]) {
    resetModelCooldowns();
    const refused = streamWith(n => n === 1 ? Response.json({ error: { message: "Unsupported reasoning / thinking level" } }, { status: 400 }) : [["Bonjour.", "stop"]]);
    assert.equal((await callWithFallback(SYS, USR, chat(provider, model))).failures.length, 0);
    assert.doesNotMatch(JSON.stringify(refused[1].body), /reasoning|thinking/);
  }
  console.log("✓ réflexion courte, avec repli si elle est refusée");

  // Groq shares one budget between its models: go straight to the next provider.
  resetModelCooldowns();
  const large = streamWith((_, s) => s.model === "gemini-3.8-flash" ? [["{}", "STOP"]]
    : Response.json({ error: { message: "Request too large for model on tokens per minute (TPM)" } }, { status: 413 }));
  const moved = await callWithFallback(SYS, USR, { ...chat("groq", "openai/gpt-oss-120b"), backups: [{ provider: "google", apiKey: "k2" }] });
  assert.equal(large.length, 2);
  assert.equal(moved.failures[0].reason, "too_large");
  // Groq's per-minute limit mentions billing: it is not an exhausted credit, and other models still answer.
  resetModelCooldowns();
  const busy = streamWith(n => n === 1 ? Response.json({ error: { code: "rate_limit_exceeded",
    message: "Rate limit reached for model on tokens per minute (TPM). Upgrade at https://console.groq.com/settings/billing" } }, { status: 429 }) : [["Bonjour.", "stop"]]);
  assert.equal((await callWithFallback(SYS, USR, chat("groq", "openai/gpt-oss-120b"))).failures[0].reason, "rate_limit");
  assert.equal(busy.length, 2);
  assert.equal(classifyFailure("m", new ProviderHttpError("groq", "Groq", 429, "", '{"error":{"code":"insufficient_quota"}}')).reason, "quota");
  // A failed JSON check is repeated on the same model without JSON mode.
  resetModelCooldowns();
  const unchecked: Record<string, unknown>[] = [];
  globalThis.fetch = async (_, init) => {
    unchecked.push(JSON.parse(String(init?.body)));
    return unchecked.length === 1 ? Response.json({ error: { code: "json_validate_failed", failed_generation: "" } }, { status: 400 })
      : Response.json({ choices: [{ message: { content: "{}" }, finish_reason: "stop" }] });
  };
  assert.equal((await callWithFallback(SYS, USR, { provider: "groq", apiKey: "k" })).failures.length, 0);
  assert.equal(unchecked[1].response_format, undefined);
  assert.equal(unchecked[1].model, unchecked[0].model);
  assert.equal(classifyFailure("m", new ProviderHttpError("groq", "Groq", 400, "", '{"error":{"code":"json_validate_failed"}}')).reason, "malformed");
  console.log("✓ erreurs Groq reconnues");

  // Timers, on a clock 100 times faster: 50 s of writing, then 17 s of silent reasoning.
  resetModelCooldowns();
  const realTimer = globalThis.setTimeout, realTimeout = AbortSignal.timeout;
  globalThis.setTimeout = ((fn: () => void, ms = 0) => realTimer(fn, ms / 100)) as typeof setTimeout;
  AbortSignal.timeout = ms => realTimeout.call(AbortSignal, Math.max(1, Math.round(ms / 100)));
  try {
    let used: string[] = [];
    const timed = (chunks: [ms: number, text: string, stop?: string][]) => {
      used = [];
      globalThis.fetch = async (_, init) => {
        used.push(JSON.parse(String(init?.body)).model);
        const encoder = new TextEncoder();
        return new Response(new ReadableStream({ async start(c) {
          init!.signal!.addEventListener("abort", () => { try { c.error(init!.signal!.reason); } catch { /* closed */ } });
          try {
            for (const [ms, content, stop] of chunks) {
              await new Promise(done => realTimer(done, ms / 100));
              c.enqueue(encoder.encode("data: " + JSON.stringify({ choices: [{ delta: { content }, finish_reason: stop ?? null }] }) + "\n\n"));
            }
            c.close();
          } catch { /* aborted */ }
        } }), { headers: { "Content-Type": "text/event-stream" } });
      };
    };
    timed([...Array.from({ length: 10 }, (): [number, string] => [5000, "mot "]), [100, "fin.", "stop"]]);
    assert.match(JSON.parse((await callWithFallback(SYS, USR, chat("groq", "openai/gpt-oss-120b"))).text).answer, /fin\.$/);
    assert.equal(used.length, 1, "un modèle qui écrit n'est pas coupé");
    timed([[17000, "Réponse.", "stop"]]);
    await callWithFallback(SYS, USR, chat("groq", "openai/gpt-oss-120b"));
    assert.equal(used.length, 1, "17 s de réflexion acceptées");
  } finally {
    globalThis.setTimeout = realTimer;
    AbortSignal.timeout = realTimeout;
  }
  console.log("✓ délais : seul le silence interrompt une réponse");
}

async function main() {
  // 1 + 6 : premier modèle Groq retiré, le suivant répond.
  resetModelCooldowns();
  calls.length = 0;
  const groq = FALLBACK_MODELS.groq;
  behaviours = { groq: (m) => (m === groq[0] ? { status: 404, body: { error: "model_not_found" } } : ok('{"a":1}')) };
  let r = await callWithFallback(SYS, USR, { provider: "groq", model: groq[0], apiKey: "k" });
  assert.equal(r.model, groq[1]);
  assert.deepEqual(calls, [`groq/${groq[0]}`, `groq/${groq[1]}`]);
  console.log("✓ secours entre modèles du même provider");

  // 6 : sans modèle imposé, le modèle en pause passe en dernier.
  calls.length = 0;
  r = await callWithFallback(SYS, USR, { provider: "groq", apiKey: "k" });
  assert.equal(calls[0], `groq/${groq[0]}`, "le modèle choisi (défaut) reste tenté en premier");
  calls.length = 0;
  r = await callWithFallback(SYS, USR, { provider: "groq", model: groq[2], apiKey: "k" });
  assert.equal(calls[0], `groq/${groq[2]}`);
  console.log("✓ modèle choisi toujours en tête");

  // 2 + 3 : clé invalide, pas de secours → aucun autre provider appelé.
  resetModelCooldowns();
  calls.length = 0;
  behaviours = { google: () => ({ status: 401, body: { error: "API key not valid" } }) };
  await assert.rejects(callWithFallback(SYS, USR, { provider: "google", apiKey: "bad" }), AllProvidersFailedError);
  assert.equal(calls.length, 1, "erreur de clé : arrêt immédiat");
  assert.ok(calls.every((c) => c.startsWith("google/")), "aucune bascule sans accord");
  console.log("✓ arrêt sur clé invalide, aucune bascule sans backups");

  // 4 : même panne, mais secours autorisé vers Groq.
  calls.length = 0;
  behaviours = { google: () => ({ status: 401, body: { error: "API key not valid" } }), groq: () => ok('{"ok":true}') };
  r = await callWithFallback(SYS, USR, { provider: "google", apiKey: "bad", backups: [{ provider: "groq", apiKey: "k2" }] });
  assert.equal(r.provider, "groq");
  assert.equal(r.failures[0].provider, "google");
  console.log("✓ bascule vers une autre clé gratuite (opt-in)");

  // 5 : relance de correction avec le modèle de secours → provider de secours.
  calls.length = 0;
  r = await callWithFallback(SYS, USR, { provider: "google", model: r.model, apiKey: "bad", backups: [{ provider: "groq", apiKey: "k2" }] });
  assert.equal(calls[0].split("/")[0], "groq");
  assert.equal(r.provider, "groq");
  console.log("✓ relance de correction sur le provider qui a répondu");

  // Quota épuisé sur tout Gemini → Groq en secours.
  resetModelCooldowns();
  calls.length = 0;
  behaviours = { google: () => ({ status: 429, body: { error: "rate" } }), groq: () => ok('{"ok":true}') };
  r = await callWithFallback(SYS, USR, { provider: "google", apiKey: "k", backups: [{ provider: "groq", apiKey: "k2" }] });
  assert.equal(r.provider, "groq");
  assert.equal(calls.filter((c) => c.startsWith("google/")).length, FALLBACK_MODELS.google.length, "tous les modèles Gemini tentés avant Groq");
  console.log("✓ tous les modèles du provider choisi tentés avant la bascule");

  resetModelCooldowns();
  for (const [provider, entries] of Object.entries(MODELS_BY_PROVIDER)) {
    for (const { model } of entries) assert.equal(providerForModel(model), provider);
  }
  assert.ok(FALLBACK_MODELS.openrouter.every(m => m.endsWith(":free") || m === "openrouter/free"));
  assert.equal(currentModel("baidu/ernie-5.5-flash-preview:free"), FALLBACK_MODELS.openrouter[0]);
  for (const provider of ["nvidia", "openrouter"] as const) {
    const ultra = "nvidia/nemotron-3-ultra-550b-a55b" + (provider === "openrouter" ? ":free" : "");
    assert.equal(currentModel(ultra), FALLBACK_MODELS[provider][0]);
    assert.equal(providerForModel(ultra), provider);
    assert.ok(!FALLBACK_MODELS[provider].includes(ultra));
  }
  const retired = "mistralai/mistral-large-4-1t-a52b";
  assert.equal(providerForModel(retired), "nvidia");
  const migrated = await callWithFallback(SYS, USR, { provider: "nvidia", apiKey: "fixture", model: retired });
  assert.equal(migrated.model, "nvidia/nemotron-3.5-lightning-30b-a3b");
  assert.equal(primaryFailure([{ reason: "timeout" }, { reason: "model_unavailable" }, { reason: "unknown" }])?.reason, "timeout");
  assert.equal(primaryFailure([{ reason: "model_unavailable" }])?.reason, "model_unavailable");

  const router = FALLBACK_MODELS.openrouter;
  behaviours = { openrouter: m => m === router[0] ? { status: 400, body: { detail: "DEGRADED function cannot be invoked" } } : ok("{}") };
  const degraded = await callWithFallback(SYS, USR, { provider: "openrouter", apiKey: "fixture" });
  assert.equal(degraded.failures[0].reason, "server");
  resetModelCooldowns();
  behaviours = { openrouter: m => m === router[0] ? { status: 504, body: {} } : ok("{}") };
  const options = { provider: "openrouter", apiKey: "fixture", model: router[0], onText: () => {} };
  await callWithFallback(SYS, USR, options);
  calls.length = 0;
  await callWithFallback(SYS, USR, options);
  assert.deepEqual(calls, ["openrouter/" + router[1]]);
  resetModelCooldowns();
  globalThis.fetch = async () => new Response('data: {"error":{"code":429}}\n\n', { headers: { "Content-Type": "text/event-stream" } });
  await assert.rejects(callWithFallback(SYS, USR, options),
    (e: unknown) => e instanceof AllProvidersFailedError && e.failures.every(f => f.reason === "rate_limit"));

  resetModelCooldowns();
  // A document request has no UI callback, but these models must still stream
  // to the server so it can distinguish a queue from a long CV generation.
  const sent: Record<string, unknown>[] = [];
  globalThis.fetch = async (_, init) => {
    sent.push(JSON.parse(String(init?.body)));
    const chunks = ['{"summary":', '"Jane Doe"}'].map(content =>
      "data: " + JSON.stringify({ choices: [{ delta: { content } }] }) + "\n\n");
    return new Response(chunks.join("") + "data: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
  };
  for (const model of ["qwen/qwen4-35b-a3b", "nvidia/nemotron-3.5-lightning-30b-a3b"]) {
    const doc = await callWithFallback(SYS, USR, { provider: "nvidia", model, apiKey: "fixture" });
    assert.equal(doc.model, model);
    assert.deepEqual(JSON.parse(doc.text), { summary: "Jane Doe" });
    assert.equal(sent.at(-1)?.stream, true);
    assert.deepEqual(sent.at(-1)?.chat_template_kwargs, { enable_thinking: false });
    assert.deepEqual(sent.at(-1)?.response_format, { type: "json_object" });
  }
  resetModelCooldowns();
  let attempts = 0;
  globalThis.fetch = async (_, init) => {
    attempts++;
    const signal = init!.signal!;
    return new Promise<Response>((_, reject) => {
      const timer = setTimeout(() => reject(new Error("deadline missed")), 1500);
      signal.addEventListener("abort", () => {
        clearTimeout(timer);
        reject(signal.reason);
      }, { once: true });
    });
  };
  await assert.rejects(callWithFallback(SYS, USR, {
    provider: "groq", apiKey: "k", deadline: Date.now() + 50,
  }), (e: unknown) => e instanceof AllProvidersFailedError && e.failures[0]?.reason === "timeout");
  assert.equal(attempts, 1);
  const stop = new AbortController();
  const pending = callWithFallback(SYS, USR, { provider: "groq", apiKey: "k", signal: stop.signal });
  stop.abort();
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(attempts, 2);

  await checkCutReplies();
  console.log("\nSecours IA : OK");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
