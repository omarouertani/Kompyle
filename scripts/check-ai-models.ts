/**
 * Vérifie que chaque modèle GRATUIT du catalogue (src/lib/ai-models.ts) existe
 * encore chez son provider et y est toujours gratuit.
 *
 *   npm run models:check
 *
 * - OpenRouter : liste publique, le modèle doit exister avec un prix de 0.
 * - NVIDIA NIM : liste publique, le modèle doit exister.
 * - Gemini / Groq : la liste demande une clé. Définissez GEMINI_API_KEY et/ou
 *   GROQ_API_KEY dans l'environnement pour les vérifier ; sinon ils sont
 *   ignorés (à contrôler sur la page tarifs / deprecations du provider).
 *
 * Les clés ne sont jamais affichées. Code de sortie 1 si un modèle manque.
 */
import { MODELS_BY_PROVIDER } from "../src/lib/ai-models";

type Result = { provider: string; model: string; ok: boolean | null; note: string };
const results: Result[] = [];

async function getJson(url: string, headers: Record<string, string> = {}) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} on ${new URL(url).host}`);
  return res.json();
}

async function checkOpenRouter() {
  const { data } = (await getJson("https://openrouter.ai/api/v1/models")) as {
    data: { id: string; pricing: { prompt: string; completion: string } }[];
  };
  for (const { model } of MODELS_BY_PROVIDER.openrouter) {
    const m = data.find((d) => d.id === model);
    const free = !!m && Number(m.pricing.prompt) === 0 && Number(m.pricing.completion) === 0;
    results.push({ provider: "openrouter", model, ok: free, note: !m ? "absent du catalogue" : free ? "gratuit" : "PAYANT" });
  }
}

async function checkNvidia() {
  const { data } = (await getJson("https://integrate.api.nvidia.com/v1/models")) as { data: { id: string }[] };
  const ids = new Set(data.map((d) => d.id));
  for (const { model } of MODELS_BY_PROVIDER.nvidia) {
    results.push({ provider: "nvidia", model, ok: ids.has(model), note: ids.has(model) ? "listé" : "absent du catalogue" });
  }
}

async function checkCloudflare() {
  for (const { model } of MODELS_BY_PROVIDER.cloudflare) {
    const slug = model.split("/").at(-1)!;
    const url = "https://developers.cloudflare.com/workers-ai/models/" + slug + "/";
    const response = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { Accept: "text/markdown" } });
    if (!response.ok) throw new Error("HTTP " + response.status + " on Cloudflare docs");
    const page = await response.text();
    const ok = page.includes(model) && !/deprecated, removed, or not found|\|\s*Deprecated\s*\|/i.test(page);
    results.push({ provider: "cloudflare", model, ok, note: ok ? "documenté (vérifier le quota du compte)" : "absent ou obsolète" });
  }
}

async function checkGemini() {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    for (const { model } of MODELS_BY_PROVIDER.google) results.push({ provider: "google", model, ok: null, note: "non vérifié (GEMINI_API_KEY absente)" });
    return;
  }
  const { models } = (await getJson("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000", { "x-goog-api-key": key })) as {
    models: { name: string }[];
  };
  const ids = new Set(models.map((m) => m.name.replace(/^models\//, "")));
  for (const { model } of MODELS_BY_PROVIDER.google) {
    results.push({ provider: "google", model, ok: ids.has(model), note: ids.has(model) ? "disponible" : "absent" });
  }
}

async function checkGroq() {
  const key = process.env.GROQ_API_KEY;
  if (!key) {
    for (const { model } of MODELS_BY_PROVIDER.groq) results.push({ provider: "groq", model, ok: null, note: "non vérifié (GROQ_API_KEY absente)" });
    return;
  }
  const { data } = (await getJson("https://api.groq.com/openai/v1/models", { Authorization: `Bearer ${key}` })) as {
    data: { id: string; active?: boolean }[];
  };
  for (const { model } of MODELS_BY_PROVIDER.groq) {
    const m = data.find((d) => d.id === model);
    const ok = !!m && m.active !== false;
    results.push({ provider: "groq", model, ok, note: ok ? "disponible" : "absent ou inactif" });
  }
}

async function main() {
  let incomplete = false;
  for (const [name, check] of [["OpenRouter", checkOpenRouter], ["NVIDIA", checkNvidia], ["Cloudflare", checkCloudflare], ["Gemini", checkGemini], ["Groq", checkGroq]] as const) {
    try {
      await check();
    } catch (err) {
      incomplete = true;
      console.error(`${name}: vérification impossible (${(err as Error).message})`);
    }
  }
  for (const r of results) console.log(`${r.ok === null ? "?" : r.ok ? "✓" : "✗"} ${r.provider.padEnd(10)} ${r.model.padEnd(42)} ${r.note}`);
  if (incomplete) process.exitCode = 1;
  const failed = results.filter((r) => r.ok === false);
  if (failed.length) {
    console.error(`\n${failed.length} modèle(s) à retirer ou remplacer dans src/lib/ai-models.ts`);
    process.exit(1);
  }
}

void main();
