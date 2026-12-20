/**
 * Vérifie la logique de secours de `callWithFallback` avec un `fetch` simulé
 * (aucun appel réseau, aucune clé réelle) :
 *  1. secours entre modèles du même provider ;
 *  2. arrêt sur erreur de clé ;
 *  3. PAS de bascule vers un autre provider sans `backups` ;
 *  4. bascule vers une autre clé gratuite quand `backups` est fourni ;
 *  5. relance de correction sur le provider de secours qui a répondu ;
 *  6. un modèle retiré est tenté en dernier au prochain appel (pause).
 *
 *   npx tsx scripts/check-ai-fallback.ts
 */
import assert from "node:assert/strict";
import { AllProvidersFailedError, callWithFallback, resetModelCooldowns } from "../src/lib/ai-orchestrator";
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
  assert.equal(migrated.model, "qwen/qwen4-35b-a3b");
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

  console.log("\nSecours IA : OK");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
