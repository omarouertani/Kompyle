import type { AIProvider, CVLang } from "@/types/cv";
import type { ImportedCV } from "./schema";
import { aiBackups } from "@/lib/ai-fallback";
import { ApiError, fetchJson, toApiError } from "@/lib/api-error";

interface TranslateDeps {
  provider: AIProvider;
  model: string;
  apiKey: string | undefined;
}

export type TranslationResult = { ok: true; cv: ImportedCV } | { ok: false; error: ApiError };

const isTranslation = (v: unknown): v is { cv: ImportedCV } => {
  const cv = (v as { cv?: ImportedCV } | null)?.cv;
  return !!cv && typeof cv === "object" && !!cv.personalInfo && Array.isArray(cv.experiences);
};

/** Demande la version `target` d'un CV importé (/api/translate-cv). Un échec
 *  est renvoyé (normalisé) : l'import reste utilisable dans sa langue d'origine
 *  et seule la traduction peut être relancée. */
export async function requestCVTranslation(
  cv: ImportedCV,
  target: CVLang,
  { provider, model, apiKey }: TranslateDeps
): Promise<TranslationResult> {
  if (!apiKey?.trim()) return { ok: false, error: new ApiError("missing_key", { provider }) };
  try {
    const data = await fetchJson(
      "/api/translate-cv",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cv, target, provider, model, apiKey, backups: aiBackups(provider) }),
      },
      isTranslation,
    );
    return { ok: true, cv: { ...data.cv, language: target } };
  } catch (err) {
    return { ok: false, error: toApiError(err) };
  }
}

/** Toast à afficher après un changement de langue de l'app (la page est
 *  remontée : le toast est transmis via sessionStorage). */
export const PENDING_TOAST_KEY = "kompyle_pending_toast";

export function setPendingToast(message: string, description?: string): void {
  try {
    sessionStorage.setItem(PENDING_TOAST_KEY, JSON.stringify({ message, description }));
  } catch {
    // stockage indisponible : pas de toast après la bascule, sans autre effet
  }
}

export function takePendingToast(): { message: string; description?: string } | null {
  try {
    const raw = sessionStorage.getItem(PENDING_TOAST_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(PENDING_TOAST_KEY);
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
