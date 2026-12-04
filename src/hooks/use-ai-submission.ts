"use client";

import { useCallback, useRef, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import type { AIProvider, CVData, CoverLetterData, AIGuardReport, AIModelTrace } from "@/types/cv";
import { getModelName } from "@/lib/ai-models";
import { ApiError, fetchJson, toApiError } from "@/lib/api-error";
import { useErrorText, type ErrorAction } from "@/hooks/use-error-text";
import { detectJobLanguage } from "@/lib/detect-language";
import type { Status } from "./use-profile-manager";
import { aiBackups } from "@/lib/ai-fallback";
import { cvRevision, letterRevision } from "@/lib/document-revision";
import { markUndoableChange } from "@/lib/undoable-change";
import { snapshotRequestBody, type AIRequestSnapshot } from "@/lib/ai-action";
import { cvScopeFragment, cvScopeText, letterScopeText, mergeCVPatch, mergeLetterPatch, type CVScope, type LetterScope } from "@/lib/ai-scope";
import type { ExperienceSummaryDTO } from "@/lib/experience-evidence";


/**
 * Résultat IA reçu alors que le document a été modifié APRÈS l'envoi de la
 * demande. Il n'est pas appliqué : l'utilisateur choisit de l'appliquer quand
 * même (annulable) ou de garder ses modifications.
 */
export interface AIConflict {
  target: "cv" | "letter";
  apply: () => void;
  /** "Keep my edits": the held result is discarded. */
  discard: () => void;
}

/** The assistant's answer to one request, bound to that request's snapshot. */
export interface AIReply {
  status: "pending" | "success" | "error" | "cancelled" | "stale" | "question" | "review";
  text: string;
  details?: string | string[] | null;
  trace?: AIModelTrace;
  guard?: AIGuardReport;
  experience?: ExperienceSummaryDTO | null;
  changes?: { before: string; after: string }[];
  question?: string;
  /** Before/after review: nothing is applied until the user clicks Apply. */
  review?: { state: "open" | "applied" | "discarded" | "held"; apply: () => void; discard: () => void };
  /** Failure: the action that fits its cause (retry the same request, check a key, pick a model). */
  recovery?: { action: ErrorAction; label: string; retryAt?: number; run: () => void };
}

interface UseAISubmissionDeps {
  /** Clé API du provider sélectionné (BYOK). Vide → l'appel est bloqué avant le réseau. */
  apiKey: string | undefined;
  locale: string;
  selectedProfile: string;
  /** Ligne DB active : une réponse tardive n'est jamais appliquée à une autre version. */
  currentProfileId: string | null;
  currentCV: CVData;
  coverLetterData: CoverLetterData | null;
  selectedTemplate: string;
  /** Creates the adapted version; resolves true once it is saved. */
  applyAdaptation: (cv: CVData) => Promise<boolean>;
  /** Saves pending edits before the page reloads in another language. */
  flushPending?: () => Promise<boolean>;
  /** Recovery actions offered on failures. */
  onRetry?: (snapshot: AIRequestSnapshot) => void;
  onOpenKeys?: () => void;
  setCurrentCV: (cv: CVData) => void;
  setCoverLetterData: (d: CoverLetterData | null) => void;
  setStatus: (s: Status) => void;
  setStatusMessage: (m: string) => void;
  setStatusDetails: (d: string | string[] | null) => void;
  setLoadingType: (t: "cv" | "letter" | null) => void;
  /** Updates the conversation entry of a request. */
  onReply: (snapshotId: string, reply: Partial<AIReply>) => void;
  t: (key: string, values?: Record<string, string>) => string;
}

/** Une lettre renvoyée par l'IA ne connaît ni la signature ni le modèle
 *  visuel choisis par l'utilisateur : on les reprend de la lettre actuelle. */
function keepLetterExtras(next: CoverLetterData, prev: CoverLetterData | null): CoverLetterData {
  if (!prev) return next;
  return {
    ...next,
    ...(prev.signature ? { signature: prev.signature } : {}),
    ...(prev.template ? { template: prev.template } : {}),
  };
}

export const identityOf = (profile: string, versionId: string | null) => `${profile}::${versionId ?? "fallback"}`;

export function useAISubmission(deps: UseAISubmissionDeps) {
  const {
    apiKey, locale, selectedProfile, currentProfileId, currentCV, coverLetterData, selectedTemplate,
    applyAdaptation, flushPending, onRetry, onOpenKeys, setCurrentCV, setCoverLetterData, setStatus, setStatusMessage, setStatusDetails, setLoadingType, onReply, t,
  } = deps;
  const describeError = useErrorText();

  const tErr = useTranslations("AIErrors");
  const tOp = useTranslations("Operation");
  const tc = useTranslations("Composer");

  const abortRef = useRef<{ controller: AbortController; snapshotId: string } | null>(null);
  const [conflict, setConflict] = useState<AIConflict | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);

  // Read at RESOLUTION time (not the values captured at launch).
  const identityRef = useRef(identityOf(selectedProfile, currentProfileId));
  const latestCV = useRef(currentCV);
  const latestLetter = useRef(coverLetterData);
  useEffect(() => {
    identityRef.current = identityOf(selectedProfile, currentProfileId);
    latestCV.current = currentCV;
    latestLetter.current = coverLetterData;
  }, [selectedProfile, currentProfileId, currentCV, coverLetterData]);

  // A pending conflict only concerns the version it was born in.
  const identity = identityOf(selectedProfile, currentProfileId);
  const [conflictOwner, setConflictOwner] = useState(identity);
  if (conflictOwner !== identity) {
    setConflictOwner(identity);
    if (conflict) setConflict(null);
  }

  const cancel = useCallback(() => abortRef.current?.controller.abort(), []);


  const setDocStatus = useCallback((status: Status, message: string, details: string | string[] | null = null) => {
    setStatus(status);
    setStatusMessage(message);
    setStatusDetails(details);
  }, [setStatus, setStatusMessage, setStatusDetails]);

  /** The document changed since the request was sent: the user decides. The
   *  request's reply stays "held" (never "applied") until that decision. */
  const holdForConflict = useCallback((s: AIRequestSnapshot, target: "cv" | "letter", apply: () => void, successMessage: string) => {
    const settle = (state: "applied" | "discarded") => onReply(s.id, { review: { state, apply: () => {}, discard: () => {} } });
    setConflict({
      target,
      apply: () => {
        if (identityRef.current !== s.identity) {
          onReply(s.id, { status: "stale", text: tc("reply_stale"), review: undefined });
          setConflict(null);
          setDocStatus("idle", "");
          return;
        }
        apply();
        setConflict(null);
        settle("applied");
        setDocStatus("success", successMessage);
      },
      discard: () => {
        setConflict(null);
        settle("discarded");
      },
    });
    onReply(s.id, { status: "review", review: { state: "held", apply: () => {}, discard: () => {} } });
    setDocStatus("error", tOp("conflict"), tOp("conflict_detail"));
  }, [setDocStatus, onReply, tOp, tc]);

  /** True (and reported) when the profile/version changed since `s` was sent. */
  const staleFor = useCallback((s: AIRequestSnapshot): boolean => {
    if (identityRef.current === s.identity) return false;
    setDocStatus("idle", "");
    onReply(s.id, { status: "stale", text: tc("reply_stale") });
    toast.info(tErr("stale_profile"));
    return true;
  }, [setDocStatus, onReply, tc, tErr]);

  /** Before/after review entry; Apply re-checks identity and conflicts at click time. */
  const offerReview = useCallback((s: AIRequestSnapshot, target: "cv" | "letter", applyFn: () => "applied" | "conflict" | "stale", base: Partial<AIReply>) => {
    const success = tc("reply_applied");
    const finish = (state: "applied" | "discarded" | "held") => onReply(s.id, { review: { state, apply: () => {}, discard: () => {} } });
    onReply(s.id, {
      ...base,
      status: "review",
      review: {
        state: "open",
        apply: () => {
          if (identityRef.current !== s.identity) {
            onReply(s.id, { status: "stale", text: tc("reply_stale"), review: undefined });
            return;
          }
          const r = applyFn();
          if (r === "applied") {
            finish("applied");
            setDocStatus("success", success);
          } else if (r === "conflict") {
            // The document changed since sending: the status bar asks "apply anyway / keep my edits".
            finish("held");
          }
        },
        discard: () => finish("discarded"),
      },
    });
    void target;
  }, [onReply, setDocStatus, tc]);

  const run = useCallback(async (s: AIRequestSnapshot): Promise<boolean> => {
    if (!apiKey?.trim()) {
      const e = describeError(new ApiError("missing_key", { provider: s.provider as AIProvider }));
      setDocStatus("error", e.message);
      onReply(s.id, {
        status: "error",
        text: e.message,
        recovery: onOpenKeys ? { action: "check_key", label: e.actionLabel, run: onOpenKeys } : undefined,
      });
      return false;
    }
    const target: "cv" | "letter" = s.kind === "generate-letter" || s.kind === "refine-letter" ? "letter" : "cv";
    /** Failure with the recovery that fits its cause; the request (instruction, document, scope, posting) is kept for a retry. */
    const fail = (err: ApiError) => {
      const e = describeError(err);
      const recovery: AIReply["recovery"] =
        e.action === "check_key" && onOpenKeys
          ? { action: e.action, label: e.actionLabel, run: onOpenKeys }
          : (e.action === "retry" || e.action === "wait") && onRetry
            ? {
                action: e.action,
                label: e.action === "wait" ? tc("retry_same") : e.actionLabel,
                retryAt: e.retryAfterSeconds ? Date.now() + e.retryAfterSeconds * 1000 : undefined,
                run: () => onRetry(s),
              }
            : undefined; // pick_model: the message says so, the model selector is next to the composer
      setDocStatus("error", e.message, e.details);
      onReply(s.id, { status: "error", text: e.message, details: e.details, recovery });
    };
    const loadingText =
      s.kind === "adapt-cv" ? t("status_loading_cv")
        : s.kind === "generate-letter" ? t("status_loading_letter")
          : s.kind === "refine-cv" ? t("status_loading_refine_cv")
            : t("status_loading_refine_letter");
    setConflict(null);
    setLoadingType(target);
    setDocStatus("loading", loadingText);
    setPendingId(s.id);
    const controller = new AbortController();
    abortRef.current = { controller, snapshotId: s.id };

    try {
      const { url, body } = snapshotRequestBody(s, { apiKey, backups: aiBackups(s.provider as AIProvider) });
      // A success whose payload cannot be used is a failure, never an empty result.
      const valid = (d: unknown): d is Record<string, unknown> => {
        if (!d || typeof d !== "object") return false;
        const o = d as Record<string, unknown>;
        if (typeof o.question === "string") return true;
        const isObj = (v: unknown) => !!v && typeof v === "object";
        if (s.kind === "adapt-cv") return isObj(o.adaptedCV);
        if (s.kind === "generate-letter") return isObj(o.coverLetter);
        if (s.kind === "refine-cv") return Array.isArray(o.changes) && (o.changes.length === 0 || isObj(o.refinedCV));
        return Array.isArray(o.changes) && (o.changes.length === 0 || isObj(o.coverLetter));
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data: any = await fetchJson(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: controller.signal }, valid);
      if (controller.signal.aborted) return false;
      if (staleFor(s)) return false;

      const trace: AIModelTrace = {
        provider: data.provider, model: data.model, requestedProvider: data.requestedProvider ?? s.provider,
        requestedModel: data.requestedModel ?? s.model, fellBack: !!data.fellBack,
      };
      const meta = { trace, guard: data.guard, experience: data.experience ?? null };
      const via = getModelName(data.model);

      if (data.question) {
        setDocStatus("idle", "");
        onReply(s.id, { ...meta, status: "question", text: data.question, question: data.question });
        return true;
      }

      if (s.kind === "adapt-cv") {
        // A NEW version is created from the CV as it was sent: nothing is overwritten.
        const jobLang = detectJobLanguage(s.job ?? "");
        if (jobLang !== locale) {
          // The page reloads in the posting's language: pending edits are saved
          // first, and the adaptation is handed over (it is saved there).
          if (flushPending && !(await flushPending())) {
            fail(new ApiError("storage_unavailable"));
            return false;
          }
          try {
            sessionStorage.setItem("pending_adapted_cv", JSON.stringify({
              adaptedCV: data.adaptedCV, originalCV: s.cv, jobDescription: s.job, profile: s.profile, template: selectedTemplate, model: data.model,
            }));
          } catch {
            // No session storage (quota, private mode): stay here, in this language.
            const saved = await applyAdaptation(data.adaptedCV);
            const text = t("status_success_cv", { provider: via });
            setDocStatus("success", text, saved ? null : tc("reply_adapted_unsaved"));
            onReply(s.id, { ...meta, status: "success", text: saved ? text : `${text} ${tc("reply_adapted_unsaved")}` });
            return true;
          }
          window.location.href = `/${jobLang}`;
          return true;
        }
        const saved = await applyAdaptation(data.adaptedCV);
        const text = t("status_success_cv", { provider: via });
        // Shown either way; "saved" is claimed only once the server confirmed it.
        setDocStatus("success", text, saved ? null : tc("reply_adapted_unsaved"));
        onReply(s.id, { ...meta, status: "success", text: saved ? text : `${text} ${tc("reply_adapted_unsaved")}` });
        return true;
      }

      if (s.kind === "generate-letter") {
        const next = data.coverLetter as CoverLetterData;
        const text = t("status_success_letter", { provider: via });
        const applyLetter = () => setCoverLetterData(keepLetterExtras(next, latestLetter.current));
        if (!s.letter) {
          // First letter: nothing to lose.
          if (letterRevision(latestLetter.current) !== letterRevision(s.letter)) {
            onReply(s.id, { ...meta, text: tc("reply_review", { provider: via }) });
            holdForConflict(s, "letter", applyLetter, text);
            return true;
          }
          applyLetter();
          setDocStatus("success", text);
          onReply(s.id, { ...meta, status: "success", text });
          return true;
        }
        setDocStatus("success", tc("reply_review_ready"));
        offerReview(s, "letter", () => {
          if (letterRevision(latestLetter.current) !== letterRevision(s.letter)) {
            holdForConflict(s, "letter", applyLetter, text);
            return "conflict";
          }
          applyLetter();
          return "applied";
        }, {
          ...meta,
          text: tc("reply_review", { provider: via }),
          changes: [{ before: letterScopeText(s.letter, { kind: "letter" }), after: letterScopeText(next, { kind: "letter" }) }],
        });
        return true;
      }

      if (s.kind === "refine-cv") {
        const scope = (data.scope ?? s.cvScope ?? { kind: "cv" }) as CVScope;
        const changes = (data.changes ?? []) as { before: string; after: string }[];
        if (changes.length === 0) {
          setDocStatus("idle", "");
          onReply(s.id, { ...meta, status: "success", text: tc("reply_no_change") });
          return true;
        }
        const refined = data.refinedCV as CVData;
        const success = t("status_success_refine", { provider: via });
        const applyCV = (): "applied" | "conflict" => {
          const latest = latestCV.current;
          if (scope.kind === "cv") {
            const write = () => setCurrentCV(markUndoableChange(refined));
            if (cvRevision(latest) !== cvRevision(s.cv)) { holdForConflict(s, "cv", write, success); return "conflict"; }
            write();
            return "applied";
          }
          // Scoped: merge ONLY the scope onto the CV as it is now (other edits are kept).
          const fragment = cvScopeFragment(refined, scope);
          const write = () => {
            const merged = fragment && mergeCVPatch(latestCV.current, scope, fragment);
            if (merged) setCurrentCV(markUndoableChange(merged));
          };
          if (cvScopeText(latest, scope) !== cvScopeText(s.cv, scope)) { holdForConflict(s, "cv", write, success); return "conflict"; }
          write();
          return "applied";
        };
        setDocStatus("success", tc("reply_review_ready"));
        offerReview(s, "cv", applyCV, { ...meta, text: tc("reply_review", { provider: via }), changes });
        return true;
      }

      // refine-letter
      const scope = (data.scope ?? s.letterScope ?? { kind: "letter" }) as LetterScope;
      const changes = (data.changes ?? []) as { before: string; after: string }[];
      if (changes.length === 0) {
        setDocStatus("idle", "");
        onReply(s.id, { ...meta, status: "success", text: tc("reply_no_change") });
        return true;
      }
      const refinedLetter = data.coverLetter as CoverLetterData;
      const success = t("status_success_refine", { provider: via });
      setDocStatus("success", tc("reply_review_ready"));
      offerReview(s, "letter", () => {
        const latest = latestLetter.current;
        const patch = scope.kind === "subject" ? { subject: refinedLetter.subject }
          : scope.kind === "paragraph" ? { paragraph: refinedLetter.paragraphs[scope.index] }
            : { subject: refinedLetter.subject, paragraphs: refinedLetter.paragraphs };
        const write = () => {
          const base = latestLetter.current;
          const merged = base && mergeLetterPatch(base, scope, patch);
          if (merged) setCoverLetterData(merged);
        };
        if (!latest || letterScopeText(latest, scope) !== letterScopeText(s.letter, scope)) { holdForConflict(s, "letter", write, success); return "conflict"; }
        write();
        return "applied";
      }, { ...meta, text: tc("reply_review", { provider: via }), changes });
      return true;
    } catch (err) {
      const e = toApiError(err);
      if (e.code === "cancelled" || controller.signal.aborted) {
        setDocStatus("cancelled", tOp("cancelled"), tOp("cancelled_detail"));
        onReply(s.id, { status: "cancelled", text: tOp("cancelled") });
        return false;
      }
      // A late failure for a profile/version the user already left is not reported on the new one.
      if (identityRef.current !== s.identity) {
        onReply(s.id, { status: "stale", text: tc("reply_stale") });
        setDocStatus("idle", "");
        return false;
      }
      fail(e);
      return false;
    } finally {
      if (abortRef.current?.controller === controller) abortRef.current = null;
      setLoadingType(null);
      setPendingId((cur) => (cur === s.id ? null : cur));
    }
  }, [apiKey, locale, selectedTemplate, applyAdaptation, flushPending, onRetry, onOpenKeys, describeError, setCurrentCV, setCoverLetterData, setLoadingType, setDocStatus, onReply, staleFor, holdForConflict, offerReview, t, tOp, tc]);

  return {
    run,
    cancel,
    pendingId,
    conflict,
    /** "Keep my edits" / dismiss: the held result is discarded (its reply says so). */
    dismissConflict: () => (conflict ? conflict.discard() : setConflict(null)),
  };
}
