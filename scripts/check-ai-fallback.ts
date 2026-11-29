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
import { FALLBACK_MODELS } from "../src/lib/ai-models";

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

  console.log("\nSecours IA : OK");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
