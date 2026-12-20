"use client";

import { useState, useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { CVData, CVLang, CoverLetterData } from "@/types/cv";
import { cvLanguage, isCVLang } from "@/lib/cv-i18n";
import { currentTemplateData, defaultLayout, emptyCV, normalizeTemplate, switchCVTemplate } from "@/lib/cv-layout";
import { DEFAULT_TEMPLATE } from "@/lib/cv-templates";
import { legacySampleOrigin, mockCV } from "@/lib/mock-cv";
import { ApiError, fetchJson, toApiError } from "@/lib/api-error";
import { getDesktop } from "@/lib/desktop";
import { v4 as uuidv4 } from "uuid";
import { writeChats } from "@/lib/chat-history";
import { aliasDocKey, dropDocHistory, sameDocument } from "@/lib/document-history";
import { commitActiveEditor, hasPendingTyping, subscribePendingTyping } from "@/lib/editor-commit";
import { markUndoableChange } from "@/lib/undoable-change";
import { stripMarkup } from "@/utils/strip-html";

const injectIds = (data: CVData): CVData => ({
  ...data,
  origin: legacySampleOrigin(data),
  skills: data.skills.map((s) => ({ ...s, id: s.id || uuidv4() })),
  experiences: data.experiences.map((e) => ({ ...e, id: e.id || uuidv4() })),
  projects: (data.projects ?? []).map((p) => ({ ...p, id: p.id || uuidv4() })),
  education: data.education.map((ed) => ({ ...ed, id: ed.id || uuidv4() })),
  layout: data.layout ?? defaultLayout(),
});

export interface CVProfile {
  id: string;
  slug: string;
  name: string;
  locale: string;
  template: string;
  role?: string | null;
  has_letter?: boolean;
  cv_data?: CVData;
  cover_letter?: CoverLetterData | null;
  /** Snapshot du CV original au moment de l'adaptation (pour le diff côte à côte). */
  original_cv?: CVData | null;
  is_adaptation: boolean;
  parent_id: string | null;
  created_at?: string;
  updated_at?: string;
  favorite?: boolean;
  archived?: boolean;
}

const isProfileRoot = (row: CVProfile) => !row.is_adaptation || row.parent_id === null;

export type Status = "idle" | "loading" | "success" | "error" | "cancelled";
export type SaveStatus = "idle" | "saving" | "saved" | "error";

/** Clé localStorage : slug du profil actif, pour le RESTAURER au rechargement. */
const ACTIVE_PROFILE_KEY = "kompyle_active_profile";

/** Mémorise le profil actif tout de suite (avant une bascule de langue qui
 *  remonte la page, sans attendre l'effet de persistance). */
export function rememberActiveProfile(slug: string): void {
  try {
    localStorage.setItem(ACTIVE_PROFILE_KEY, slug);
  } catch {
    // stockage indisponible (navigation privée) — on continue sans persistance
  }
}

const recentDocumentKey = (slug: string) => `kompyle_recent_document:${slug}`;

function rememberDocument(slug: string, id: string) {
  try {
    localStorage.setItem(recentDocumentKey(slug), id);
  } catch {
    // The document can still be opened without browser storage.
  }
}

function recentDocument(slug: string) {
  try {
    return localStorage.getItem(recentDocumentKey(slug));
  } catch {
    return null;
  }
}

function readStoredProfile(): string {
  try {
    return localStorage.getItem(ACTIVE_PROFILE_KEY) || "";
  } catch {
    return "";
  }
}

/** Slug URL-safe à partir d'un nom libre (accents retirés). */
function slugify(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "") || `profil-${uuidv4()}`
  );
}

/** CV d'EXEMPLE (mock) : ouvert seulement quand la bibliothèque est CONFIRMÉE vide. */
function getFallbackCV(template: string, lang: CVLang): CVData {
  return injectIds(mockCV(template, lang));
}

/** Nom lisible d'une adaptation : titre du CV (rôle, sinon nom) + date courte. */
function adaptationName(cv: CVData, locale: string): string {
  const title = cv.personalInfo?.role?.trim() || cv.personalInfo?.name?.trim() || "CV";
  const date = new Date().toLocaleDateString(locale === "fr" ? "fr-FR" : "en-US", {
    day: "2-digit",
    month: "short",
  });
  return `${title} · ${date}`;
}

const JSON_HEADERS = { "Content-Type": "application/json" };

const isRow = (v: unknown): v is CVProfile =>
  !!v && typeof v === "object" && typeof (v as CVProfile).id === "string" && typeof (v as CVProfile).slug === "string";
type DocumentRow = CVProfile & { cv_data: CVData };

async function readDocument(row: CVProfile): Promise<DocumentRow> {
  const get = (id: string) => fetchJson<DocumentRow>("/api/cv-profiles/" + encodeURIComponent(id), { method: "GET" },
    (value): value is DocumentRow => isRow(value) && value.id === id && !!value.cv_data?.personalInfo);
  const document = await get(row.id);
  if (document.is_adaptation && !document.original_cv && document.parent_id) {
    document.original_cv = (await get(document.parent_id)).cv_data;
  }
  return document;
}

const isRowList = (v: unknown): v is CVProfile[] => Array.isArray(v) && v.every(isRow);
const isAck = (v: unknown): v is { id: string; updated_at?: string } =>
  !!v && typeof v === "object" && typeof (v as { id?: unknown }).id === "string";

// ─── Save tracking ───────────────────────────────────────────────────────────
// Each document opened in the editor (one DB row: a profile in one language, or
// one adapted version) has a TRACK. Every edit bumps a revision; a save sends
// the latest data with the revision it carries, and only a SUCCESSFUL answer
// acknowledges that revision. Saves go through ONE queue, so an older request
// can never land after a newer one, nor clear the dirty state of later edits.
// The CV and the letter are tracked separately and reconciled on the same row.

/** How to create the row on the first save (no row exists yet). */
interface CreateSpec {
  kind: "main" | "adaptation";
  slug: string;
  name: string;
  locale: string;
  parentId: string | null;
  /** Slug of the main profile, to find the parent if it was unknown. */
  parentSlug?: string;
  /** Sample saved for the first time: name and slug come from the CV as it is then. */
  nameFromCV?: boolean;
  originalCV?: CVData | null;
}

interface DocTrack {
  key: string;
  /** Stable identity of the document for its undo history (`row:<id>` or `draft:<key>`). */
  docKey: string;
  id: string | null;
  create?: CreateSpec;
  cv: { rev: number; ack: number; data: CVData; template: string; savedJson: string };
  letter: { rev: number; ack: number; data: CoverLetterData | null; savedJson: string };
  inflight: number;
  error: ApiError | null;
  /** Automatic retries already made for the current failure (updates only). */
  retries: number;
}

const isDirty = (t: DocTrack) => t.cv.rev > t.cv.ack || t.letter.rev > t.letter.ack || (!t.id && !!t.create && t.cv.rev > 0);
/** The deleted document is no longer saved: nothing it holds is pending. */
function markSettled(t: DocTrack) {
  t.cv.ack = t.cv.rev;
  t.letter.ack = t.letter.rev;
  t.error = null;
}

/** Delays of the automatic retries of a failed UPDATE (idempotent). Creation is never retried automatically. */
const AUTO_RETRY_MS = [5_000, 15_000, 30_000];

export interface SaveSummary {
  status: SaveStatus;
  /** Edits of the open document, or of a document left before they were saved. */
  dirty: boolean;
  error: ApiError | null;
  /** A document other than the open one has edits that could not be saved. */
  otherFailed: boolean;
}

export function useProfileManager(locale: string) {
  const [selectedProfile, setSelectedProfile] = useState<string>("");
  const [selectedTemplate, setSelectedTemplate] = useState<string>(DEFAULT_TEMPLATE);
  const [allRows, setAllRows] = useState<CVProfile[]>([]);
  const allRowsRef = useRef<CVProfile[]>([]);
  const [profilesLoading, setProfilesLoading] = useState(true);
  /** Vrai tant que le tout premier chargement n'est pas résolu (réussi ou non). */
  const [initialLoading, setInitialLoading] = useState(true);
  /** Le document affiché vient bien de la bibliothèque (ou d'une bibliothèque confirmée vide). */
  const [documentReady, setDocumentReady] = useState(false);
  const documentReadyRef = useRef(false);
  /** The library could not be read. Before any document: blocking (retry); later: the current document is kept. */
  const [libraryError, setLibraryError] = useState<ApiError | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  /** Ligne DB du profil principal (jamais une adaptation). */
  const [mainProfileId, setMainProfileId] = useState<string | null>(null);
  /** Ligne DB actuellement éditée (profil principal OU adaptation). */
  const [currentProfileId, setCurrentProfileId] = useState<string | null>(null);

  const uiLang: CVLang = isCVLang(locale) ? locale : "fr";
  const [currentCV, setCurrentCV] = useState<CVData>(() => getFallbackCV(DEFAULT_TEMPLATE, uiLang));
  const [originalCV, setOriginalCV] = useState<CVData | null>(null);
  const [isAdapted, setIsAdapted] = useState(false);
  const [coverLetterData, setCoverLetterData] = useState<CoverLetterData | null>(null);

  const [status, setStatus] = useState<Status>("idle");
  const [statusMessage, setStatusMessage] = useState("");
  const [statusDetails, setStatusDetails] = useState<string | string[] | null>(null);
  const [loadingType, setLoadingType] = useState<"cv" | "letter" | null>(null);

  const isInitialLoad = useRef(true);
  /** Slug+locale dont le PROCHAIN re-run de l'effet de chargement est ignoré (resynchronisation interne). */
  const resyncSkipRef = useRef<string | null>(null);
  /** Slug actually loaded (a failed switch goes back to it). */
  const loadedSlugRef = useRef<string>("");

  // ── Save tracks ──
  const tracks = useRef(new Map<string, DocTrack>());
  const currentKeyRef = useRef<string>("");
  /** Identity of the open document (undo history, late-callback guard). */
  const [documentKey, setDocumentKeyState] = useState("");
  const documentKeyRef = useRef("");
  /** Model shown, readable from callbacks without re-creating them. */
  const selectedTemplateRef = useRef(selectedTemplate);
  useEffect(() => {
    selectedTemplateRef.current = selectedTemplate;
  }, [selectedTemplate]);
  /** Records a CV edit in the open document's save track (set below). */
  const recordCVRef = useRef<(cv: CVData, template: string | null) => void>(() => {});
  const setDocumentKey = useCallback((key: string) => {
    documentKeyRef.current = key;
    setDocumentKeyState(key);
  }, []);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const [save, setSave] = useState<SaveSummary>({ status: "idle", dirty: false, error: null, otherFailed: false });
  const savedFlashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setRows = useCallback((rows: CVProfile[]) => {
    const summaries = rows.map((row) => {
      if (!row.cv_data && !("cover_letter" in row) && !("original_cv" in row)) return row;
      const summary = { ...row, role: row.cv_data?.personalInfo.role ?? row.role,
        has_letter: "cover_letter" in row ? !!row.cover_letter : row.has_letter };
      delete summary.cv_data;
      delete summary.cover_letter;
      delete summary.original_cv;
      return summary;
    });
    allRowsRef.current = summaries;
    setAllRows(summaries);
  }, []);

  /** Recomputes the save summary shown to the user from the tracks. */
  const publish = useCallback((justSaved = false) => {
    const cur = tracks.current.get(currentKeyRef.current);
    let otherFailed = false;
    let anyDirty = false;
    let otherError: ApiError | null = null;
    for (const tr of tracks.current.values()) {
      if (isDirty(tr)) anyDirty = true;
      if (tr !== cur && tr.error && isDirty(tr)) {
        otherFailed = true;
        otherError ??= tr.error;
      }
    }
    const error = (cur && isDirty(cur) ? cur.error : null) ?? otherError;
    const saving = cur ? cur.inflight > 0 : false;
    const status: SaveStatus = saving ? "saving" : error ? "error" : justSaved ? "saved" : "idle";
    if (savedFlashTimer.current) clearTimeout(savedFlashTimer.current);
    if (status === "saved") {
      savedFlashTimer.current = setTimeout(() => setSave((s) => (s.status === "saved" ? { ...s, status: "idle" } : s)), 2000);
    }
    setSave((prev) =>
      prev.status === status && prev.dirty === anyDirty && prev.error === error && prev.otherFailed === otherFailed
        ? prev
        : { status, dirty: anyDirty, error, otherFailed },
    );
    // Forget clean tracks of documents that are no longer open.
    for (const [key, tr] of tracks.current) {
      if (key !== currentKeyRef.current && !isDirty(tr) && tr.inflight === 0) tracks.current.delete(key);
    }
  }, []);

  /** Opens a new track for the document now shown (the previous one keeps its pending edits). */
  const openTrack = useCallback(
    (init: { id: string | null; cv: CVData; template: string; letter: CoverLetterData | null; create?: CreateSpec; dirtyCV?: boolean }): string => {
      const key = uuidv4();
      const cvJson = JSON.stringify(init.cv);
      const docKey = init.id ? `row:${init.id}` : `draft:${key}`;
      tracks.current.set(key, {
        key,
        docKey,
        id: init.id,
        create: init.create,
        cv: { rev: init.dirtyCV ? 1 : 0, ack: 0, data: init.cv, template: init.template, savedJson: init.dirtyCV ? "" : cvJson },
        letter: { rev: 0, ack: 0, data: init.letter, savedJson: JSON.stringify(init.letter ?? null) },
        inflight: 0,
        error: null,
        retries: 0,
      });
      currentKeyRef.current = key;
      setDocumentKey(docKey);
      return key;
    },
    [setDocumentKey],
  );

  const enqueue = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const next = chain.current.then(task, task);
    chain.current = next.catch(() => undefined);
    return next;
  }, []);

  /** Resolves the parent row of an adaptation created while it was unknown. */
  const resolveParent = useCallback(async (spec: CreateSpec): Promise<string | null> => {
    if (spec.parentId || !spec.parentSlug) return spec.parentId;
    const rows = await fetchJson<CVProfile[]>(`/api/cv-profiles?slug=${encodeURIComponent(spec.parentSlug)}`, { method: "GET" }, isRowList);
    const main = rows.find((r) => !r.is_adaptation && r.locale === spec.locale) ?? rows.find((r) => !r.is_adaptation);
    return main?.id ?? null;
  }, []);

  const scheduleRef = useRef<(key: string, ms: number) => void>(() => {});

  /**
   * Saves what is pending in one document. Resolves true when everything that
   * was pending at send time is confirmed by the server.
   */
  const saveDoc = useCallback(
    (key: string): Promise<boolean> =>
      enqueue(async () => {
        const tr = tracks.current.get(key);
        if (!tr) return true;
        const pendingTimer = timers.current.get(key);
        if (pendingTimer) {
          clearTimeout(pendingTimer);
          timers.current.delete(key);
        }

        const cvRev = tr.cv.rev;
        const letterRev = tr.letter.rev;
        const cvData = tr.cv.data;
        const template = tr.cv.template;
        const letterData = tr.letter.data;
        const cvJson = cvRev > tr.cv.ack || !tr.id ? JSON.stringify(cvData) : null;
        const letterJson = letterRev > tr.letter.ack || !tr.id ? JSON.stringify(letterData ?? null) : null;
        const sendCV = cvJson !== null && (cvJson !== tr.cv.savedJson || !tr.id);
        const sendLetter = letterJson !== null && (letterJson !== tr.letter.savedJson || !tr.id);

        // Nothing actually changed since the last confirmed save.
        if (tr.id && !sendCV && !sendLetter) {
          tr.cv.ack = Math.max(tr.cv.ack, cvRev);
          tr.letter.ack = Math.max(tr.letter.ack, letterRev);
          tr.error = null;
          publish();
          return !isDirty(tr);
        }
        if (!tr.id && !tr.create) return false;

        tr.inflight++;
        publish();
        try {
          if (!tr.id) {
            const spec = tr.create!;
            if (spec.nameFromCV) {
              const fromCV = stripMarkup(cvData.personalInfo?.name ?? "").trim();
              if (fromCV && fromCV !== spec.name) {
                spec.name = fromCV;
                const base = slugify(fromCV);
                spec.slug = allRowsRef.current.some((r) => r.slug === base) ? `${base}-${uuidv4()}` : base;
              }
            }
            const parentId = spec.kind === "adaptation" ? await resolveParent(spec) : null;
            if (spec.kind === "adaptation" && spec.parentId === null) spec.parentId = parentId;
            const row = await fetchJson<CVProfile>(
              "/api/cv-profiles",
              {
                method: "POST",
                headers: JSON_HEADERS,
                body: JSON.stringify({
                  slug: spec.slug,
                  name: spec.name,
                  locale: spec.locale,
                  template,
                  cv_data: cvData,
                  cover_letter: letterData,
                  original_cv: spec.originalCV ?? null,
                  is_adaptation: spec.kind === "adaptation",
                  parent_id: spec.kind === "adaptation" ? parentId : null,
                }),
              },
              isRow,
            );
            tr.id = row.id;
            tr.create = undefined;
            // The draft became a row: its undo history follows it.
            const rowKey = `row:${row.id}`;
            aliasDocKey(tr.docKey, rowKey);
            tr.docKey = rowKey;
            if (currentKeyRef.current === key) {
              setDocumentKey(rowKey);
              setCurrentProfileId(row.id);
              const parentSlug = allRowsRef.current.find((entry) => entry.id === row.parent_id)?.slug;
              const profileSlug = spec.kind === "main" ? row.slug : parentSlug ?? row.slug;
              rememberDocument(profileSlug, row.id);
              if (spec.kind === "main") {
                setMainProfileId(row.id);
                if (loadedSlugRef.current !== row.slug) {
                  // The sample became a real profile: select it without reloading
                  // (a reload would replace edits made during this request).
                  loadedSlugRef.current = row.slug;
                  resyncSkipRef.current = `${row.slug}::${locale}`;
                  setSelectedProfile(row.slug);
                }
              }
              if (spec.kind === "adaptation" && !parentSlug) {
                loadedSlugRef.current = profileSlug;
                resyncSkipRef.current = `${profileSlug}::${locale}`;
                setSelectedProfile(profileSlug);
              }
            }
            setRows([...allRowsRef.current.filter((r) => r.id !== row.id), row]);
          } else {
            const ack = await fetchJson(
              `/api/cv-profiles/${tr.id}`,
              {
                method: "PUT",
                headers: JSON_HEADERS,
                body: JSON.stringify({
                  ...(sendCV ? { cv_data: cvData, template } : {}),
                  ...(sendLetter ? { cover_letter: letterData ?? null } : {}),
                }),
              },
              isAck,
            );
            setRows(allRowsRef.current.map((row) => row.id === tr.id ? {
              ...row,
              ...(sendCV ? { cv_data: cvData, template } : {}),
              ...(sendLetter ? { has_letter: !!letterData } : {}),
              updated_at: ack.updated_at ?? new Date().toISOString(),
            } : row));
          }
          // Acknowledge exactly what was sent (later edits stay dirty).
          tr.cv.ack = Math.max(tr.cv.ack, cvRev);
          if (cvJson !== null) tr.cv.savedJson = cvJson;
          tr.letter.ack = Math.max(tr.letter.ack, letterRev);
          if (letterJson !== null) tr.letter.savedJson = letterJson;
          tr.error = null;
          tr.retries = 0;
          tr.inflight--;
          publish(key === currentKeyRef.current && !isDirty(tr));
          // Edits made while this request was in flight.
          if (isDirty(tr)) scheduleRef.current(key, 800);
          return !isDirty(tr);
        } catch (err) {
          tr.error = toApiError(err);
          tr.inflight--;
          // An update is idempotent: retried a few times for transient failures.
          if (tr.id && tr.error.retryable && tr.retries < AUTO_RETRY_MS.length) {
            const wait = Math.max(AUTO_RETRY_MS[tr.retries], (tr.error.retryAfterSeconds ?? 0) * 1000);
            tr.retries++;
            scheduleRef.current(key, wait);
          }
          publish();
          return false;
        }
      }),
    [enqueue, publish, resolveParent, setRows, locale, setDocumentKey],
  );

  const schedule = useCallback(
    (key: string, ms: number) => {
      const prev = timers.current.get(key);
      if (prev) clearTimeout(prev);
      timers.current.set(
        key,
        setTimeout(() => {
          timers.current.delete(key);
          void saveDoc(key);
        }, ms),
      );
    },
    [saveDoc],
  );
  useEffect(() => {
    scheduleRef.current = schedule;
  }, [schedule]);

  /**
   * Editor change of the CV, bound to the document it was made in. A change
   * for a document that is no longer open (late callback, undo of a document
   * left) is refused: it never replaces the open CV nor reaches its autosave.
   */
  const updateCV = useCallback((next: CVData, docKey?: string): boolean => {
    if (docKey && !sameDocument(docKey, documentKeyRef.current)) return false;
    // Undo / redo across a model change: the layout names its model.
    // Only a change OF that mark switches the model (an old CV may carry a
    // stale mark that its ordinary edits simply keep).
    const template = next.layout?.template;
    const shown = tracks.current.get(currentKeyRef.current)?.cv.data;
    const switchModel = !!template && template !== selectedTemplateRef.current && template !== shown?.layout?.template;
    if (switchModel) {
      selectedTemplateRef.current = template;
      setSelectedTemplate(template);
    }
    // Recorded in the save track NOW (not after the next render), so a save
    // requested in the same event (Ctrl+S right after a keystroke) sends it.
    recordCVRef.current(next, switchModel ? template : null);
    setCurrentCV(next);
    return true;
  }, []);

  /** Saves every document with pending edits; true once ALL of them are confirmed. */
  const flushPending = useCallback(async (): Promise<boolean> => {
    const keys = [...tracks.current.values()].filter(isDirty).map((tr) => tr.key);
    if (keys.length === 0) return true;
    for (const tr of tracks.current.values()) tr.retries = 0;
    const results = await Promise.all(keys.map((k) => saveDoc(k)));
    return results.every(Boolean);
  }, [saveDoc]);

  /**
   * Explicit save (Ctrl+S / Cmd+S, Save button, desktop close): the focused
   * text field is committed first (its last keystrokes, caret kept), then every
   * pending document is saved. Saves run in one queue and always send the
   * latest data, so an autosave already in flight cannot overwrite this one.
   */
  const saveNow = useCallback((): Promise<boolean> => {
    commitActiveEditor();
    return flushPending();
  }, [flushPending]);

  /** Saves now and answers the open document's row id (null when it could not be saved). Revisions hang on it. */
  const savedDocumentId = useCallback(async (): Promise<string | null> => {
    await saveNow();
    return tracks.current.get(currentKeyRef.current)?.id ?? null;
  }, [saveNow]);

  /**
   * Puts a revision back in the open document: one change (one Undo brings the
   * state from just before back), saved like any edit. Older revisions go
   * through the same normalisation as a document read from the database.
   */
  const restoreRevision = useCallback(
    (cv: CVData, template: string) => {
      const prev = tracks.current.get(currentKeyRef.current)?.cv.data;
      if (!prev) return;
      const to = normalizeTemplate(template);
      const loaded = injectIds(currentTemplateData(cv, to));
      const restored: CVData = { ...loaded, layout: { ...(loaded.layout ?? defaultLayout()), template: to } };
      const before: CVData = { ...prev, layout: { ...(prev.layout ?? defaultLayout()), template: selectedTemplateRef.current } };
      updateCV(markUndoableChange(restored, before));
    },
    [updateCV],
  );

  /** Manual save / Retry: CV and letter, current document and any that failed in the background. */
  const handleSave = useCallback(() => {
    void saveNow();
  }, [saveNow]);

  /** Profils principaux (un par slug, en privilégiant la langue courante). */
  const profiles = useMemo(() => {
    const mains = allRows.filter(isProfileRoot);
    const bySlug = new Map<string, CVProfile>();
    for (const m of mains) {
      const current = bySlug.get(m.slug);
      if (!current || (m.locale === locale && current.locale !== locale)) bySlug.set(m.slug, m);
    }
    return [...bySlug.values()];
  }, [allRows, locale]);

  /** Adaptations du profil sélectionné, regroupées par SLUG (toutes langues). */
  const versions = useMemo(() => {
    const mainIds = new Set(allRows.filter((r) => !r.is_adaptation && r.slug === selectedProfile).map((r) => r.id));
    return allRows.filter((p) => p.is_adaptation && p.parent_id != null && mainIds.has(p.parent_id));
  }, [allRows, selectedProfile]);

  /**
   * Reads library metadata only. A failure keeps the known rows (never replaced by
   * an empty list) and is returned to the caller, who decides what to show.
   */
  const fetchProfiles = useCallback(async (): Promise<{ ok: true; rows: CVProfile[] } | { ok: false; error: ApiError }> => {
    try {
      const rows = await fetchJson<CVProfile[]>("/api/cv-profiles", { method: "GET" }, isRowList);
      setRows(rows);
      return { ok: true, rows };
    } catch (err) {
      return { ok: false, error: toApiError(err) };
    }
  }, [setRows]);

  /** Leaves the open document: its pending edits are saved in the background. */
  const leaveCurrent = useCallback(() => {
    const cur = tracks.current.get(currentKeyRef.current);
    if (cur && isDirty(cur)) void saveDoc(cur.key);
  }, [saveDoc]);

  /** Charge un CV (ligne DB) dans l'éditeur sans déclencher l'auto-save. */
  const loadRow = useCallback(
    (row: { cv_data: CVData; template: string; id: string; cover_letter?: CoverLetterData | null }) => {
      leaveCurrent();
      isInitialLoad.current = true;
      // A row left with edits still being saved: reopen THOSE edits, not the older copy read from the database.
      const pending = [...tracks.current.values()].find((tr) => tr.id === row.id && (isDirty(tr) || tr.inflight > 0));
      if (pending && pending.key === currentKeyRef.current) {
        // Already open with edits being saved: nothing to reload.
        isInitialLoad.current = false;
      } else if (pending) {
        currentKeyRef.current = pending.key;
        setDocumentKey(pending.docKey);
        setCurrentCV(pending.cv.data);
        setSelectedTemplate(normalizeTemplate(pending.cv.template));
        setCoverLetterData(pending.letter.data);
      } else {
        const cv = injectIds(currentTemplateData(row.cv_data, row.template));
        const template = normalizeTemplate(row.template);
        setCurrentCV(cv);
        setSelectedTemplate(template);
        setCoverLetterData(row.cover_letter ?? null);
        openTrack({ id: row.id, cv, template, letter: row.cover_letter ?? null });
      }
      setCurrentProfileId(row.id);
      publish();
    },
    [leaveCurrent, openTrack, publish, setDocumentKey],
  );

  /** Opens a document that has no row yet (sample, or sample shown in the other language). */
  const loadUnsaved = useCallback(
    (cv: CVData, template: string, create: CreateSpec) => {
      leaveCurrent();
      isInitialLoad.current = true;
      setCurrentCV(cv);
      setSelectedTemplate(normalizeTemplate(template));
      setCoverLetterData(null);
      setCurrentProfileId(null);
      openTrack({ id: null, cv, template: normalizeTemplate(template), letter: null, create });
      publish();
    },
    [leaveCurrent, openTrack, publish],
  );

  const resetStatus = useCallback(() => {
    setOriginalCV(null);
    setIsAdapted(false);
    setStatus("idle");
    setStatusMessage("");
    setStatusDetails(null);
  }, []);

  const navigation = useRef(0);
  const openDocumentRow = useCallback((row: DocumentRow, rows: CVProfile[]) => {
    const main = row.is_adaptation ? rows.find((entry) => entry.id === row.parent_id) : row;
    const slug = main?.slug ?? row.slug;
    resetStatus();
    loadRow(row);
    setMainProfileId(main?.id ?? null);
    rememberDocument(slug, row.id);
    if (row.is_adaptation) {
      const original = row.original_cv;
      setOriginalCV(original ? injectIds(currentTemplateData(original, row.template)) : null);
      setIsAdapted(true);
    }
    return slug;
  }, [loadRow, resetStatus]);

  const openSample = useCallback((rows: CVProfile[]) => {
    const fallback = getFallbackCV(DEFAULT_TEMPLATE, uiLang);
    const name = stripMarkup(fallback.personalInfo?.name ?? "").trim() || "CV";
    const base = slugify(name);
    const slug = rows.some((row) => row.slug === base) ? `${base}-${uuidv4()}` : base;
    loadUnsaved(fallback, DEFAULT_TEMPLATE, { kind: "main", slug, name, locale: uiLang, parentId: null, nameFromCV: true });
    setMainProfileId(null);
    resetStatus();
  }, [loadUnsaved, resetStatus, uiLang]);

  /** Resumes the exact saved document, then falls back to a base CV. */
  const loadMainProfile = useCallback(
    async (slug: string, isCancelled?: () => boolean): Promise<{ ok: true; slug: string } | { ok: false; error: ApiError }> => {
      const ticket = ++navigation.current;
      const res = await fetchProfiles();
      if (isCancelled?.()) return { ok: true, slug };
      if (!res.ok) return res;
      const roots = res.rows.filter(isProfileRoot);
      const group = roots.filter((r) => r.slug === slug);
      const active = roots.filter((r) => !r.archived);
      const main = group.find((r) => r.locale === locale) ?? group[0] ??
        active.find((r) => r.locale === locale) ?? active[0];
      if (main) {
        const rootIds = new Set(roots.filter((r) => r.slug === main.slug).map((r) => r.id));
        const recent = recentDocument(main.slug);
        const row = res.rows.find((r) => r.id === recent && (rootIds.has(r.id) || !!r.parent_id && rootIds.has(r.parent_id))) ?? main;
        try {
          const document = await readDocument(row);
          if (isCancelled?.() || ticket !== navigation.current) return { ok: true, slug: loadedSlugRef.current };
          return { ok: true, slug: openDocumentRow(document, res.rows) };
        } catch (error) {
          return { ok: false, error: toApiError(error) };
        }
      }
      // No active profile: show the example without opening an archived document.
      openSample(res.rows);
      return { ok: true, slug: "" };
    },
    [fetchProfiles, openDocumentRow, openSample, locale],
  );

  const markReady = useCallback(() => {
    documentReadyRef.current = true;
    setDocumentReady(true);
    setLibraryError(null);
  }, []);

  // Chargement initial, changement de profil/langue (+ CV adapté en attente après bascule de langue)
  useEffect(() => {
    let cancelled = false;
    const isCancelled = () => cancelled;
    (async () => {
      await Promise.resolve();
      if (cancelled) return;

      const slug = selectedProfile || readStoredProfile();
      if (resyncSkipRef.current !== null && resyncSkipRef.current === `${slug}::${locale}`) {
        resyncSkipRef.current = null;
        setProfilesLoading(false);
        return;
      }
      setProfilesLoading(true);
      const res = await loadMainProfile(slug, isCancelled);
      if (cancelled) return;
      setProfilesLoading(false);
      setInitialLoading(false);
      if (!res.ok) {
        // Nothing replaced: the open document and the known profiles stay.
        setLibraryError(res.error);
        if (documentReadyRef.current && selectedProfile !== loadedSlugRef.current) {
          resyncSkipRef.current = `${loadedSlugRef.current}::${locale}`;
          setSelectedProfile(loadedSlugRef.current);
        }
        return;
      }
      markReady();
      loadedSlugRef.current = res.slug;
      if (res.slug !== selectedProfile) {
        resyncSkipRef.current = `${res.slug}::${locale}`;
        setSelectedProfile(res.slug);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProfile, locale, reloadKey]);

  /** Reads the library again after a failure (Retry). */
  const retryLibrary = useCallback(() => {
    setLibraryError(null);
    resyncSkipRef.current = null;
    setReloadKey((k) => k + 1);
  }, []);

  // Persiste le profil actif pour le restaurer au prochain démarrage.
  useEffect(() => {
    if (!selectedProfile) return;
    rememberActiveProfile(selectedProfile);
  }, [selectedProfile]);

  const handleProfileChange = useCallback((profile: string) => {
    ++navigation.current;
    commitActiveEditor();
    setSelectedProfile(profile);
    // l'effet [selectedProfile] sauvegarde le document quitté puis charge le profil
  }, []);

  /** Change de template ET aligne la structure du layout. */
  /**
   * Model change: ONE undo step. Undo brings back the previous model with its
   * exact layout; redo the new model (the layout carries its model, see
   * `updateCV`). Content and per-block settings are kept (`switchCVTemplate`).
   */
  const changeTemplate = useCallback((template: string) => {
    const from = selectedTemplate;
    if (from === template) return;
    const prev = currentCV;
    const before: CVData = { ...prev, layout: { ...(prev.layout ?? defaultLayout()), template: from } };
    const next = markUndoableChange(switchCVTemplate(prev, from, template), before);
    setSelectedTemplate(template);
    setCurrentCV(next);
  }, [selectedTemplate, currentCV]);

  /** A slug that no main profile uses yet. */
  const uniqueSlug = useCallback((name: string) => {
    const base = slugify(name);
    const used = new Set(allRowsRef.current.map((r) => r.slug));
    return used.has(base) ? `${base}-${uuidv4()}` : base;
  }, []);

  /** Creates a profile in the document's language and opens it after saving. */
  const createProfile = useCallback(
    async (name: string, { language = uiLang, template = DEFAULT_TEMPLATE, cv }: {
      language?: CVLang; template?: string; cv?: CVData;
    } = {}): Promise<{ slug: string } | { error: ApiError }> => {
      const trimmed = name.trim();
      if (!trimmed) return { error: new ApiError("invalid_request") };

      const cvData = injectIds({ ...(cv ?? emptyCV(template)), language });

      const attempt = (slug: string) =>
        fetchJson<CVProfile>(
          "/api/cv-profiles",
          { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ slug, name: trimmed, template, locale: language, cv_data: cvData }) },
          isRow,
        );
      let slug = uniqueSlug(trimmed);
      try {
        let row: CVProfile;
        try {
          row = await attempt(slug);
        } catch (err) {
          // Taken meanwhile (another window): one more try with a fresh suffix.
          if (toApiError(err).code !== "conflict") throw err;
          slug = `${slugify(trimmed)}-${uuidv4()}`;
          row = await attempt(slug);
        }
        setRows([...allRowsRef.current, row]);
        rememberDocument(slug, row.id);
        setSelectedProfile(slug);
        rememberActiveProfile(slug);
        return { slug };
      } catch (err) {
        return { error: toApiError(err) };
      }
    },
    [uiLang, uniqueSlug, setRows],
  );

  /** Bascule entre CV principal et une adaptation (dropdown de versions). */
  const openLinkedDocument = useCallback(async (id: string) => {
    const ticket = ++navigation.current;
    const row = allRowsRef.current.find((entry) => entry.id === id);
    if (!row) return false;
    if (currentProfileId === id) return selectedProfile;
    commitActiveEditor();
    let document: DocumentRow;
    try {
      document = await readDocument(row);
    } catch (error) {
      if (ticket === navigation.current) setLibraryError(toApiError(error));
      return false;
    }
    if (ticket !== navigation.current || !allRowsRef.current.some((entry) => entry.id === id)) return false;
    commitActiveEditor();
    setLibraryError(null);
    const slug = openDocumentRow(document, allRowsRef.current);
    if (selectedProfile !== slug) {
      loadedSlugRef.current = slug;
      resyncSkipRef.current = slug + "::" + locale;
      setSelectedProfile(slug);
    }
    return slug;
  }, [currentProfileId, selectedProfile, openDocumentRow, locale]);

  const selectVersion = useCallback((id: string) => { openLinkedDocument(id); }, [openLinkedDocument]);

  const openProfileLanguage = (slug: string, language: CVLang) => {
    const row = allRowsRef.current.find((entry) => entry.slug === slug && entry.locale === language && !entry.is_adaptation);
    return row ? openLinkedDocument(row.id) : false;
  };

  // An unsaved document can acquire a different slug while the translation
  // review is open. Resolve the parent from the confirmed row, never a stale slug.
  const translationProfile = async (sourceKey: string) => {
    const track = tracks.current.get(currentKeyRef.current);
    if (!track || !sameDocument(track.docKey, sourceKey)) throw new ApiError("conflict");
    if (!track.id && !(await saveDoc(track.key))) throw new ApiError("storage_unavailable");
    if (currentKeyRef.current !== track.key) throw new ApiError("conflict");
    const rows = allRowsRef.current;
    const row = rows.find(r => r.id === track.id);
    const base = row?.is_adaptation ? rows.find(r => r.id === row.parent_id) : row;
    if (!base) throw new ApiError("not_found");
    return base.slug;
  };

  const saveImportedLanguage = async (slug: string, language: CVLang, cv: CVData, template: string, createOnly = false) => {
    const rows = allRowsRef.current;
    const base = rows.find((row) => row.slug === slug && !row.is_adaptation);
    if (!base) throw new ApiError("not_found");
    const existing = rows.find((row) => row.slug === slug && row.locale === language && !row.is_adaptation);
    const cvData = injectIds(cv);
    if (existing && createOnly) throw new ApiError("conflict");
    if (existing) {
      const ack = await fetchJson("/api/cv-profiles/" + existing.id, {
        method: "PUT", headers: JSON_HEADERS, body: JSON.stringify({ cv_data: cvData, template }),
      }, isAck);
      setRows(allRowsRef.current.map((row) => row.id === existing.id ? {
        ...row, cv_data: cvData, template, updated_at: ack.updated_at ?? new Date().toISOString(),
      } : row));
      await openLinkedDocument(existing.id);
    } else {
      const row = await fetchJson<CVProfile>("/api/cv-profiles", {
        method: "POST", headers: JSON_HEADERS,
        body: JSON.stringify({ slug, name: base.name, locale: language, template, cv_data: cvData, add_language: true }),
      }, isRow);
      setRows([...allRowsRef.current, { ...row, archived: base.archived, favorite: base.favorite }]);
      await openLinkedDocument(row.id);
    }
  };


  /**
   * L'adaptation IA devient une NOUVELLE version liée au profil principal (le
   * CV original n'est jamais écrasé). Elle reste « non enregistrée » tant que
   * le serveur ne l'a pas confirmée ; Retry la recrée sans dupliquer.
   */
  const applyAdaptation = useCallback(
    async (adaptedCV: CVData, name?: string, onOpened?: (documentKey: string) => void): Promise<boolean> => {
      const language = cvLanguage(adaptedCV);
      const mainCV = currentCV;
      leaveCurrent();
      isInitialLoad.current = true;
      setCurrentCV({ ...adaptedCV, language });
      setOriginalCV(mainCV);
      setIsAdapted(true);
      setCoverLetterData(null);
      setCurrentProfileId(null);
      const key = openTrack({
        id: null,
        cv: { ...adaptedCV, language },
        template: selectedTemplate,
        letter: null,
        dirtyCV: true,
        create: {
          kind: "adaptation",
          slug: `${selectedProfile || "cv"}-adapt-${uuidv4()}`,
          name: name?.trim() || adaptationName(adaptedCV, language),
          locale: language,
          parentId: mainProfileId,
          parentSlug: selectedProfile || undefined,
          originalCV: mainCV,
        },
      });
      onOpened?.(tracks.current.get(key)!.docKey);
      publish();
      const ok = await saveDoc(key);
      if (ok) await fetchProfiles();
      return ok;
    },
    [currentCV, selectedProfile, selectedTemplate, mainProfileId, leaveCurrent, openTrack, publish, saveDoc, fetchProfiles]
  );

  // Edits of the CV (and template) → revision + auto-save 2 s after the last one.
  // PERF : pas de JSON.stringify ici (photo base64) : la comparaison a lieu au save.
  const recordCV = useCallback(
    (cv: CVData, template: string | null) => {
      const tr = tracks.current.get(currentKeyRef.current);
      if (!tr) return;
      const nextTemplate = template ?? tr.cv.template;
      // Already recorded synchronously by `updateCV` (same object): no second revision.
      if (tr.cv.data === cv && tr.cv.template === nextTemplate) return;
      tr.cv.rev++;
      tr.cv.data = cv;
      tr.cv.template = nextTemplate;
      publish();
      schedule(tr.key, 2000);
    },
    [publish, schedule],
  );
  useEffect(() => {
    recordCVRef.current = recordCV;
  }, [recordCV]);
  useEffect(() => {
    if (isInitialLoad.current) {
      isInitialLoad.current = false;
      return;
    }
    recordCV(currentCV, selectedTemplate);
  }, [currentCV, selectedTemplate, recordCV]);

  // Edits of the letter → its own revision (letter-only changes are saved too).
  useEffect(() => {
    const tr = tracks.current.get(currentKeyRef.current);
    if (!tr) return;
    if (tr.letter.data === coverLetterData) return;
    tr.letter.data = coverLetterData;
    if (JSON.stringify(coverLetterData ?? null) === tr.letter.savedJson && tr.letter.rev === tr.letter.ack) return;
    tr.letter.rev++;
    publish();
    schedule(tr.key, 1500);
  }, [coverLetterData, publish, schedule]);

  const renameProfile = async (slug: string, name: string) => {
    await fetchJson("/api/cv-profiles", { method: "PATCH", headers: JSON_HEADERS, body: JSON.stringify({ slug, name }) });
    await fetchProfiles();
  };

  const setProfilePreferences = async (slug: string, preferences: { favorite?: boolean; archived?: boolean }) => {
    const updated = await fetchJson<{ favorite: boolean; archived: boolean }>("/api/cv-profiles", {
      method: "PATCH", headers: JSON_HEADERS, body: JSON.stringify({ slug, ...preferences }),
    });
    setRows(allRowsRef.current.map((row) => row.slug === slug ? { ...row, ...updated } : row));
  };

  const renameVersion = async (id: string, name: string) => {
    await fetchJson("/api/cv-profiles/" + id, { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify({ name }) }, isAck);
    setRows(allRowsRef.current.map((row) => row.id === id ? { ...row, name } : row));
  };

  const duplicateProfile = async (source: string, name: string) => {
    if (!(await saveNow())) throw new ApiError("storage_unavailable");
    const slug = uniqueSlug(name);
    const rows = await fetchJson<CVProfile[]>("/api/cv-profiles", {
      method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ slug, name, duplicate_from: source }),
    }, isRowList);
    setRows([...allRowsRef.current, ...rows]);
    const roots = rows.filter(isProfileRoot);
    const row = roots.find((entry) => entry.locale === uiLang) ?? roots[0];
    if (row) await openLinkedDocument(row.id);
  };

  const addProfileLanguage = async (root: CVProfile, language: CVLang) => {
    const template = normalizeTemplate(root.template);
    const row = await fetchJson<CVProfile>("/api/cv-profiles", {
      method: "POST", headers: JSON_HEADERS,
      body: JSON.stringify({ slug: root.slug, name: root.name, locale: language, template, add_language: true, cv_data: { ...emptyCV(template), language } }),
    }, isRow);
    setRows([...allRowsRef.current, { ...row, archived: root.archived, favorite: root.favorite }]);
    await openLinkedDocument(row.id);
  };

  const deleteProfile = async (slug: string) => {
    if (!(await saveNow())) throw new ApiError("storage_unavailable");
    const ids = new Set(allRowsRef.current.filter((row) => row.slug === slug && isProfileRoot(row)).map((row) => row.id));
    for (const row of allRowsRef.current) if (row.parent_id && ids.has(row.parent_id)) ids.add(row.id);
    try {
      await fetchJson("/api/cv-profiles?slug=" + encodeURIComponent(slug), { method: "DELETE" });
    } catch (error) {
      if (toApiError(error).code !== "not_found") throw error;
    }
    for (const id of ids) {
      dropDocHistory("row:" + id);
      void writeChats("row:" + id, null).catch(() => {});
    }
    for (const [key, track] of tracks.current) {
      if (track.id && ids.has(track.id)) tracks.current.delete(key);
    }
    setRows(allRowsRef.current.filter((row) => !ids.has(row.id)));
    try {
      localStorage.removeItem(recentDocumentKey(slug));
      if (readStoredProfile() === slug) localStorage.removeItem(ACTIVE_PROFILE_KEY);
    } catch {
      // Browser storage is optional.
    }
    if (slug === selectedProfile) {
      const next = allRowsRef.current.find((row) => isProfileRoot(row) && !row.archived);
      if (next) await openLinkedDocument(next.id);
      else {
        openSample(allRowsRef.current);
        loadedSlugRef.current = "";
        resyncSkipRef.current = `::${locale}`;
        setSelectedProfile("");
      }
    }
    publish();
  };

  /** Supprime un CV adapté (version) puis revient au CV principal. */
  const deleteVersion = useCallback(
    async (id: string): Promise<boolean> => {
      try {
        await fetchJson(`/api/cv-profiles/${id}`, { method: "DELETE" });
      } catch (err) {
        if (toApiError(err).code !== "not_found") return false;
      }
      dropDocHistory(`row:${id}`);
      void writeChats("row:" + id, null).catch(() => {});
      for (const [key, tr] of tracks.current) {
        if (tr.id === id) {
          if (key === currentKeyRef.current) markSettled(tr);
          else tracks.current.delete(key);
        }
      }
      setRows(allRowsRef.current.filter((r) => r.id !== id));
      await fetchProfiles();
      const main = mainProfileId ? allRowsRef.current.find((r) => r.id === mainProfileId) : undefined;
      if (main) selectVersion(main.id);
      else retryLibrary();
      return true;
    },
    [setRows, fetchProfiles, mainProfileId, selectVersion, retryLibrary]
  );

  // Leaving the page: save what is pending. Only a confirmed answer acknowledges it.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") void saveNow();
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      // Keystrokes still in the focused field join the last save attempt.
      commitActiveEditor();
      const dirty = [...tracks.current.values()].filter(isDirty);
      if (dirty.length === 0) return;
      // Last attempt, best effort (keepalive bodies are limited to 64 KB and the
      // answer is never seen): it is NOT counted as saved.
      for (const tr of dirty) {
        if (!tr.id) continue;
        const body = JSON.stringify({
          ...(tr.cv.rev > tr.cv.ack ? { cv_data: tr.cv.data, template: tr.cv.template } : {}),
          ...(tr.letter.rev > tr.letter.ack ? { cover_letter: tr.letter.data ?? null } : {}),
        });
        if (body.length < 60_000) {
          fetch(`/api/cv-profiles/${tr.id}`, { method: "PUT", headers: JSON_HEADERS, body, keepalive: true }).catch(() => {});
        }
      }
      // Browser: ask the user to stay. Desktop: the window already asked the page to save first.
      if (!getDesktop()) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [saveNow]);

  // Desktop window: knows when edits are pending (keystrokes not committed yet
  // included), and asks to save them before closing.
  const typingPending = useSyncExternalStore(subscribePendingTyping, hasPendingTyping, () => false);
  useEffect(() => {
    getDesktop()?.setUnsaved?.(save.dirty || typingPending);
  }, [save.dirty, typingPending]);
  useEffect(() => getDesktop()?.onSaveRequest?.(saveNow), [saveNow]);

  useEffect(() => {
    const timerMap = timers.current;
    return () => {
      for (const timer of timerMap.values()) clearTimeout(timer);
      if (savedFlashTimer.current) clearTimeout(savedFlashTimer.current);
    };
  }, []);

  return {
    selectedProfile,
    saveImportedLanguage,
    translationProfile,
    selectedTemplate,
    setSelectedTemplate,
    changeTemplate,
    currentCV,
    setCurrentCV,
    updateCV,
    documentKey,
    originalCV,
    setOriginalCV,
    isAdapted,
    setIsAdapted,
    coverLetterData,
    setCoverLetterData,
    status,
    setStatus,
    statusMessage,
    setStatusMessage,
    statusDetails,
    setStatusDetails,
    loadingType,
    setLoadingType,
    handleProfileChange,
    createProfile,
    renameProfile,
    renameVersion,
    duplicateProfile,
    addProfileLanguage,
    setProfilePreferences,
    resumeDocument: recentDocument,
    libraryRows: allRows,
    deleteProfile,
    deleteVersion,
    profiles,
    profilesLoading,
    initialLoading,
    documentReady,
    libraryError,
    retryLibrary,
    versions,
    mainProfileId,
    currentProfileId,
    selectVersion,
    openLinkedDocument,
    openProfileLanguage,
    applyAdaptation,
    saveStatus: save.status,
    saveError: save.error,
    saveOtherFailed: save.otherFailed,
    hasUnsavedChanges: save.dirty,
    handleSave,
    saveNow,
    savedDocumentId,
    restoreRevision,
    flushPending,
  };
}
