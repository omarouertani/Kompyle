"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import type { CVData, CoverLetterData } from "@/types/cv";
import {
  ArrowUp,
  BotMessageSquare,
  Check,
  CircleAlert,
  Copy,
  CornerUpLeft,
  Crosshair,
  Eye,
  FilePenLine,
  FileText,
  FileUp,
  Info,
  KeyRound,
  Loader2,
  RotateCcw,
  Mail,
  Maximize2,
  Paperclip,
  ShieldCheck,
  Square,
  SquarePen,
  WandSparkles,
  X,
} from "@/components/icons";
import { cn } from "@/lib/utils";
import { PromptInput, PromptInputTextarea, PromptInputToolbar } from "@/components/ui/prompt-input";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { Conversation, ConversationEmptyState } from "@/components/ai-elements/conversation";
import { Message, MessageContent, MessageFooter } from "@/components/ai-elements/message";
import { Suggestion, Suggestions } from "@/components/ai-elements/suggestion";
import { CareerChat, type ChatProps } from "./CareerChat";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { ModelSelect } from "@/components/ai/ModelSelect";
import {
  effectiveLetterIntent,
  resolveAIAction,
  snapshotContent,
  type AIAction,
  type AIDocument,
  type AIRequestSnapshot,
  type CVIntent,
  type LetterIntent,
} from "@/lib/ai-action";
import { useShortcutPlatform } from "@/lib/shortcuts";
import { matchesShortcut, shortcutAria, shortcutKeys } from "@/lib/shortcut-bindings";
import {
  cvScopeExists,
  cvScopeKey,
  cvScopeOptions,
  letterScopeExists,
  letterScopeKey,
  letterScopeOptions,
  parseCVScopeKey,
  parseLetterScopeKey,
  type CVScope,
  CANVAS_SELECTION_EVENT,
  type LetterScope,
} from "@/lib/ai-scope";
import type { AIReply } from "@/hooks/use-ai-submission";
import { getModelName } from "@/lib/ai-models";
import { useFormatMonths } from "@/lib/format-duration";
import { stripHtml } from "@/utils/strip-html";
import { copyText } from "@/lib/clipboard";
import { toast } from "sonner";
import { ErrorDetails } from "@/components/ui/error-details";

/** One turn of the conversation: the frozen request, or the answer bound to it. */
export type ChatItem =
  | { id: string; role: "user"; snapshot: AIRequestSnapshot }
  | { id: string; role: "assistant"; snapshotId: string; document: AIDocument; reply: AIReply };

export type SubmitOutcome = "ok" | "failed" | "question";

/** Canvas block id → CV scope ("content_summary", "experience_2", "custom_x"…). */
export function scopeFromCanvasSelection(ids: string[], cv: CVData): CVScope | null {
  const id = ids[0];
  if (!id) return null;
  if (/summary/.test(id)) return { kind: "summary" };
  const exp = id.match(/experience_(\d+)/);
  if (exp) {
    const e = cv.experiences[Number(exp[1])];
    return e ? { kind: "experience", id: e.id || `experience-${exp[1]}` } : null;
  }
  if (/project/.test(id)) return { kind: "projects" };
  if (/skills/.test(id)) return { kind: "skills" };
  const custom = id.match(/custom_(.+)$/);
  if (custom && cv.customSections?.some((c) => c.id === custom[1])) return { kind: "custom", id: custom[1] };
  return null;
}


interface AssistantPanelProps extends Pick<ChatProps, "provider" | "apiKey" | "onEditCV" | "onEditLetter" | "onTranslate"> {
  chatKey: string;
  prepareInterview: boolean;
  onInterviewReady: () => void;
  storageKey: string;
  expanded: boolean;
  onExpand: () => void;
  document: AIDocument;
  cv: CVData;
  letter: CoverLetterData | null;
  profile: string;
  versionId: string | null;
  identity: string;
  versionLabel: string;
  jobDescription: string;
  onJobDescriptionChange: (value: string) => void;
  model: string;
  onModelChange: (model: string) => void;
  keyMissing: boolean;
  onOpenKeys: () => void;
  busy: boolean;
  thread: ChatItem[];
  onClearThread: () => void;
  onSubmit: (snapshot: AIRequestSnapshot) => Promise<SubmitOutcome>;
  onCancel: () => void;
  onOpenImport: () => void;
  /** Actions shown under a successful answer (view the document, run the ATS…). */
  replyActions: (item: Extract<ChatItem, { role: "assistant" }>) => React.ReactNode;
  /** Cross-document shortcuts (clearly labelled as such). */
  onSecondary: (kind: "generate-letter" | "adapt-cv") => void;
  /** Incremented by the page to switch the CV composer to "Edit" (after an adaptation). */
  editAfterKey?: number;
  /** Hides the dock (header button). */
  onHide?: () => void;
}

/** Identity and time of a request: called only when the user sends. */
const newSnapshotStamp = () => {
  const createdAt = Date.now();
  return { id: `${createdAt}-${Math.random().toString(36).slice(2, 8)}`, createdAt };
};

const wordCount = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);

export function AssistantPanel(props: AssistantPanelProps) {
  const {
    document: doc, cv, letter, profile, versionId, identity, versionLabel, jobDescription, onJobDescriptionChange,
    provider, model, onModelChange, keyMissing, onOpenKeys, busy, thread, onClearThread, onSubmit, onCancel, onOpenImport,
    replyActions, onSecondary, editAfterKey, onHide,
  } = props;
  const coach = useTranslations("Coach");
  const [view, setView] = useState<"chat" | "document">(doc === "cv" ? "chat" : "document");
  const [lastDoc, setLastDoc] = useState(doc);
  if (props.prepareInterview && view !== "chat") setView("chat");
  const latest = thread.at(-1);
  const [seenTurn, setSeenTurn] = useState(thread.at(-1)?.id);
  if (doc !== lastDoc || thread.at(-1)?.id !== seenTurn) {
    setLastDoc(doc);
    setSeenTurn(thread.at(-1)?.id);
    if (doc === "ats" || thread.at(-1)?.id !== seenTurn) setView("document");
  }
  const tc = useTranslations("Composer");
  const tw = useTranslations("Workspace");
  const te = useTranslations("AIErrors");
  const tl = useTranslations("LeftPanel");

  const [cvIntent, setCvIntent] = useState<CVIntent>("adapt");
  const [letterIntent, setLetterIntent] = useState<LetterIntent>("edit");
  const [cvScopeKeyState, setCvScopeKey] = useState("summary");
  const [letterScopeKeyState, setLetterScopeKey] = useState("letter");
  const [attachJob, setAttachJob] = useState(true);
  /** Instruction drafts, kept per profile, version, document and purpose. */
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  // After an adaptation the natural next step is editing (adjusted during render).
  const [seenEditKey, setSeenEditKey] = useState(editAfterKey);
  if (seenEditKey !== editAfterKey) {
    setSeenEditKey(editAfterKey);
    setCvIntent("edit");
  }

  // Scopes that no longer exist (other version, deleted item) fall back to a real one.
  const cvScope: CVScope = useMemo(() => {
    const s = parseCVScopeKey(cvScopeKeyState);
    return cvScopeExists(cv, s) ? s : { kind: "summary" };
  }, [cv, cvScopeKeyState]);
  const letterScope: LetterScope = useMemo(() => {
    const s = parseLetterScopeKey(letterScopeKeyState);
    return letterScopeExists(letter, s) ? s : { kind: "letter" };
  }, [letter, letterScopeKeyState]);

  // A canvas selection preselects the scope (the user can still change it).
  useEffect(() => {
    const onSelection = (e: Event) => {
      const ids = (e as CustomEvent<string[]>).detail ?? [];
      const scope = scopeFromCanvasSelection(ids, cv);
      if (scope) setCvScopeKey(cvScopeKey(scope));
    };
    const showSelection = () => setView("document");
    window.addEventListener(CANVAS_SELECTION_EVENT, onSelection);
    window.addEventListener("kompyle:edit-selection", showSelection);
    return () => {
      window.removeEventListener(CANVAS_SELECTION_EVENT, onSelection);
      window.removeEventListener("kompyle:edit-selection", showSelection);
    };
  }, [cv]);

  const baseInput = {
    document: doc, cvIntent, letterIntent, cvScope, letterScope, jobDescription, attachJob, hasLetter: !!letter, busy,
  };
  const purposeOf = resolveAIAction({ ...baseInput, instruction: "" }).purpose;
  const draftKey = `${profile}::${versionId ?? "main"}::${doc}::${purposeOf}`;
  const instruction = drafts[draftKey] ?? "";
  const setInstruction = (value: string) => setDrafts((d) => ({ ...d, [draftKey]: value }));

  const action: AIAction = resolveAIAction({ ...baseInput, instruction });

  // ─── Labels ─────────────────────────────────────────────────────────────
  const cvScopeLabel = (s: CVScope): string => {
    const opt = cvScopeOptions(cv).find((o) => o.key === cvScopeKey(s));
    switch (s.kind) {
      case "summary": return tc("scope_summary");
      case "skills": return tc("scope_skills");
      case "projects": return tc("scope_projects");
      case "experience": return tc("scope_experience", { name: opt?.name ?? tc("scope_untitled") });
      case "custom": return tc("scope_custom", { name: opt?.name ?? tc("scope_untitled") });
      default: return tc("scope_cv");
    }
  };
  const letterScopeLabel = (s: LetterScope): string => {
    if (s.kind === "subject") return tc("scope_subject");
    if (s.kind === "paragraph") {
      const first = stripHtml(letter?.paragraphs[s.index] ?? "").trim().split(/\s+/).slice(0, 5).join(" ");
      return tc("scope_paragraph", { n: String(s.index + 1), start: first ? `${first}…` : "" });
    }
    return tc("scope_letter");
  };
  const docLabel = doc === "cv" ? tc("doc_cv") : doc === "letter" ? tc("doc_letter") : tc("doc_ats");
  const scopeLabel =
    action.kind === "refine-cv" ? cvScopeLabel(cvScope)
      : action.kind === "refine-letter" ? letterScopeLabel(letterScope)
        : action.kind === "adapt-cv" ? tc("scope_new_version")
          : action.kind === "generate-letter" ? (letter ? tc("scope_replace_letter") : tc("scope_new_letter"))
            : tc("scope_audit");

  // ─── Snapshot (the display and the request come from it) ─────────────────
  const buildSnapshot = (): AIRequestSnapshot => {
    const cvScopeForRequest = action.kind === "refine-cv" ? cvScope : null;
    return {
      ...newSnapshotStamp(),
      kind: action.kind,
      label: action.label,
      document: doc,
      identity,
      profile,
      versionId,
      versionLabel,
      cvScope: cvScopeForRequest,
      letterScope: action.kind === "refine-letter" ? letterScope : null,
      scopeLabel,
      instruction: action.instruction,
      job: action.job,
      content: action.kind === "ats-check" ? "" : snapshotContent(action.kind, cv, letter, cvScopeForRequest),
      provider,
      model,
      cv,
      letter,
    };
  };

  const submit = async () => {
    if (!action.canSubmit) return;
    const snapshot = buildSnapshot();
    const sentInstruction = instruction;
    const key = draftKey;
    if (action.instruction) setDrafts((d) => ({ ...d, [key]: "" }));
    const outcome = await onSubmit(snapshot);
    // A failed request or a follow-up question gives the instruction back.
    if (outcome !== "ok" && sentInstruction) setDrafts((d) => (d[key] ? d : { ...d, [key]: sentInstruction }));
  };

  const platform = useShortcutPlatform();
  const shortcut = shortcutKeys("submitAssistant", platform).join("+");
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!e.repeat && !e.nativeEvent.isComposing && matchesShortcut("submitAssistant", e, platform)) {
      e.preventDefault();
      void submit();
    }
  };

  // ─── Suggestions (fill the field, never send) ───────────────────────────
  const suggestionKeys: string[] =
    action.kind === "adapt-cv" ? ["sg_adapt_backend", "sg_adapt_keywords"]
      : action.kind === "generate-letter" ? ["sg_letter_example", "sg_letter_tone"]
        : action.kind === "refine-letter"
          ? letterScope.kind === "paragraph" ? ["sg_paragraph_specific", "sg_paragraph_shorter"]
            : letterScope.kind === "subject" ? ["sg_subject_specific"]
              : ["sg_letter_warmer", "sg_letter_shorter"]
          : action.kind === "refine-cv"
            ? cvScope.kind === "summary" ? ["sg_summary_60", "sg_summary_lead"]
              : cvScope.kind === "skills" ? ["sg_skills_order"]
                : cvScope.kind === "experience" ? ["sg_exp_concise", "sg_exp_quantify"]
                  : cvScope.kind === "cv" ? ["sg_cv_onepage"]
                    : ["sg_section_concise"]
            : [];


  const blockerText =
    action.blocker === "need_job" ? tc("need_job") : action.blocker === "need_instruction" ? tc("need_instruction") : null;

  // Preview of the content to send (built from the same snapshot function).
  const [previewOpen, setPreviewOpen] = useState(false);
  const preview = previewOpen && action.kind !== "ats-check" ? buildSnapshot() : null;

  /** "Reuse": puts a sent request back in the composer (same document only). */
  const reuse = (s: AIRequestSnapshot) => {
    if (s.document !== doc) return;
    if (s.kind === "adapt-cv") setCvIntent("adapt");
    if (s.kind === "refine-cv") { setCvIntent("edit"); if (s.cvScope) setCvScopeKey(cvScopeKey(s.cvScope)); }
    if (s.kind === "generate-letter") setLetterIntent("draft");
    if (s.kind === "refine-letter") { setLetterIntent("edit"); if (s.letterScope) setLetterScopeKey(letterScopeKey(s.letterScope)); }
    if (s.job) onJobDescriptionChange(s.job);
    if (s.instruction) {
      const key = `${s.profile}::${s.versionId ?? "main"}::${s.document}::${PURPOSE_OF[s.kind]}`;
      setDrafts((d) => ({ ...d, [key]: s.instruction ?? "" }));
    }
  };

  const hasJob = jobDescription.trim().length >= 20;
  const jobWords = String(wordCount(jobDescription));

  const jobField = (
    <PromptInputTextarea
      aria-label={tc("job_label")}
      placeholder={tl("placeholder")}
      value={jobDescription}
      onChange={(e) => onJobDescriptionChange(e.target.value)}
      onKeyDown={onKeyDown}
      disabled={busy}
      minHeight={action.primaryField === "job" ? 84 : 44}
      maxHeight={200}
    />
  );
  const instructionField = (
    <PromptInputTextarea
      aria-label={action.primaryField === "instruction" ? tc("instruction_label") : tc("instruction_optional_label")}
      placeholder={action.primaryField === "instruction" ? tc(`placeholder_${action.kind === "refine-letter" ? "letter" : "cv"}_edit`) : tc("placeholder_optional")}
      value={instruction}
      onChange={(e) => setInstruction(e.target.value)}
      onKeyDown={onKeyDown}
      disabled={busy}
      minHeight={action.primaryField === "instruction" ? 64 : 34}
      maxHeight={180}
    />
  );

  // ─── Intent + scope dropdowns (bottom bar) ───────────────────────────────
  const intentSelect =
    doc === "cv" ? (
      <Select value={cvIntent} items={{ adapt: tc("intent_adapt"), edit: tc("intent_edit") }} onValueChange={(v) => v && setCvIntent(v as CVIntent)} disabled={busy}>
        <SelectTrigger size="xs" className="shrink-0" aria-label={tc("intent_label")} title={tc(cvIntent === "adapt" ? "intent_adapt" : "intent_edit")}>
          {cvIntent === "adapt" ? <WandSparkles className="size-3.5" /> : <FilePenLine className="size-3.5" />}
          <SelectValue>{tc(cvIntent === "adapt" ? "intent_adapt_short" : "intent_edit_short")}</SelectValue>
        </SelectTrigger>
        <SelectContent side="top" className="w-52">
          <SelectItem value="adapt"><WandSparkles className="size-3.5 text-muted-foreground" />{tc("intent_adapt")}</SelectItem>
          <SelectItem value="edit"><FilePenLine className="size-3.5 text-muted-foreground" />{tc("intent_edit")}</SelectItem>
        </SelectContent>
      </Select>
    ) : doc === "letter" ? (
      <Select
        value={effectiveLetterIntent({ letterIntent, hasLetter: !!letter })}
        items={{ draft: tc("intent_draft"), edit: tc("intent_revise") }}
        onValueChange={(v) => v && setLetterIntent(v as LetterIntent)}
        disabled={busy}
      >
        <SelectTrigger size="xs" className="shrink-0" aria-label={tc("intent_label")}>
          {effectiveLetterIntent({ letterIntent, hasLetter: !!letter }) === "draft" ? <FileText className="size-3.5" /> : <FilePenLine className="size-3.5" />}
          <SelectValue>{tc(effectiveLetterIntent({ letterIntent, hasLetter: !!letter }) === "draft" ? "intent_draft_short" : "intent_revise_short")}</SelectValue>
        </SelectTrigger>
        <SelectContent side="top" className="w-56">
          <SelectItem value="draft"><FileText className="size-3.5 text-muted-foreground" />{tc("intent_draft")}</SelectItem>
          <SelectItem value="edit" disabled={!letter}>
            <FilePenLine className="size-3.5 text-muted-foreground" />
            <span className="flex min-w-0 flex-col">
              {tc("intent_revise")}
              {!letter && <span className="text-xs font-normal text-muted-foreground">{tc("intent_revise_hint")}</span>}
            </span>
          </SelectItem>
        </SelectContent>
      </Select>
    ) : null;

  const cvScopeItems = Object.fromEntries(cvScopeOptions(cv).map((o) => [o.key, cvScopeLabel(o.scope)]));
  const letterScopeItems = Object.fromEntries(letterScopeOptions(letter).map((s) => [letterScopeKey(s), letterScopeLabel(s)]));
  const scopeSelect =
    action.kind === "refine-cv" ? (
      <Select value={cvScopeKey(cvScope)} items={cvScopeItems} onValueChange={(v) => v && setCvScopeKey(v)} disabled={busy}>
        <SelectTrigger size="xs" aria-label={tc("scope_label")} className="h-6 max-w-full px-1.5" title={scopeLabel}>
          <Crosshair className="size-3" />
          <SelectValue />
        </SelectTrigger>
        <SelectContent side="top" className="w-72">
          {cvScopeOptions(cv).map((o) => (
            <SelectItem key={o.key} value={o.key}>{cvScopeLabel(o.scope)}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    ) : action.kind === "refine-letter" ? (
      <Select value={letterScopeKey(letterScope)} items={letterScopeItems} onValueChange={(v) => v && setLetterScopeKey(v)} disabled={busy}>
        <SelectTrigger size="xs" aria-label={tc("scope_label")} className="h-6 max-w-full px-1.5" title={scopeLabel}>
          <Crosshair className="size-3" />
          <SelectValue />
        </SelectTrigger>
        <SelectContent side="top" className="w-72">
          {letterScopeOptions(letter).map((s) => (
            <SelectItem key={letterScopeKey(s)} value={letterScopeKey(s)}>{letterScopeLabel(s)}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    ) : (
      <span className="flex h-6 min-w-0 items-center gap-1 px-1.5 text-xs text-muted-foreground" title={scopeLabel}>
        <Crosshair className="size-3 shrink-0" />
        <span className="truncate">{scopeLabel}</span>
      </span>
    );

  const DocIcon = doc === "cv" ? FileText : doc === "letter" ? Mail : ShieldCheck;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Header: title + icon actions */}
      <div className="flex h-12 shrink-0 items-center justify-between gap-1 px-3">
        <SegmentedControl value={view} onChange={setView} aria-label={tw("assistant")}
          options={[{ value: "chat", label: coach("discussion") }, { value: "document", label: coach("document") }]} />
        <div className="flex items-center gap-0.5">
          {view === "document" && <IconButton label={tc("clear_thread")} onClick={onClearThread} disabled={busy || thread.length === 0}>
            <SquarePen />
          </IconButton>}
          <IconButton label={coach(props.expanded ? "collapse" : "expand")} aria-pressed={props.expanded} onClick={props.onExpand}><Maximize2 /></IconButton>
          {onHide && (
            <IconButton label={tw("assistant_hide")} shortcut={shortcutKeys("togglePanel", platform).join("+")} onClick={onHide}>
              <X />
            </IconButton>
          )}
        </div>
      </div>

      <div hidden={view !== "chat"} className={view === "chat" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
        {props.storageKey && <CareerChat key={props.chatKey} {...props} letterView={doc === "letter"} onDocument={() => setView("document")} />}
      </div>
      {view === "document" && <>
      <div className="sr-only" role="status" aria-atomic="true">
        {latest?.role === "assistant" && latest.reply.text}
      </div>
      <Conversation aria-live="off" scrollKey={thread.map((m) => (m.role === "assistant" ? `${m.id}:${m.reply.status}:${m.reply.review?.state ?? ""}` : m.id)).join(",")}>
        {thread.length === 0 ? (
          <ConversationEmptyState
            icon={<BotMessageSquare size={22} strokeWidth={1.5} />}
            title={tc(`empty_title_${doc}`)}
            description={tc(`empty_body_${doc}`)}
          >
            {doc === "cv" && (
              <Suggestions className="mt-1">
                <Suggestion icon={<FileUp className="size-3" />} onClick={onOpenImport}>{tc("s_import")}</Suggestion>
                <Suggestion icon={<FilePenLine className="size-3" />} onClick={() => { setCvIntent("edit"); setCvScopeKey("summary"); }}>{tc("s_edit_summary")}</Suggestion>
              </Suggestions>
            )}
          </ConversationEmptyState>
        ) : (
          thread.map((item) =>
            item.role === "user" ? (
              <SentMessage key={item.id} snapshot={item.snapshot} onReuse={item.snapshot.document === doc && !busy ? () => reuse(item.snapshot) : undefined} />
            ) : (
              <ReplyMessage key={item.id} item={item} actions={replyActions(item)} />
            ),
          )
        )}
      </Conversation>

      {/* Composer */}
      <div className="assistant-composer flex max-h-[68%] shrink-0 flex-col gap-1.5 overflow-y-auto px-3 pt-1 pb-3">
        {/* Suggestions fill the field; sending stays an explicit action */}
        {suggestionKeys.length > 0 && !busy && (
          <div className="assistant-suggestions no-scrollbar -mx-3 flex gap-1 overflow-x-auto px-3">
            {suggestionKeys.map((k) => (
              <Suggestion key={k} className="shrink-0" onClick={() => setInstruction(instruction.trim() ? `${instruction.trim()} ${tc(k)}` : tc(k))}>
                {tc(k)}
              </Suggestion>
            ))}
          </div>
        )}

        <PromptInput data-tour="composer" className="shrink-0 rounded-2xl bg-elevated">
          {/* Context: target document, version, job posting — visible before sending */}
          <div role="group" aria-label={tc("context_label")} className="flex min-w-0 items-center gap-1 px-2 pt-1.5 text-xs text-muted-foreground">
            <span className="flex min-w-0 items-center gap-1 rounded-md bg-muted/70 px-1.5 py-0.5" title={`${docLabel} · ${versionLabel}`}>
              <DocIcon className="size-3 shrink-0" />
              <span className="shrink-0 font-medium text-foreground">{docLabel}</span>
              <span className="truncate">· {versionLabel}</span>
            </span>
            {action.primaryField === "instruction" ? (
              <button
                type="button"
                aria-pressed={attachJob && hasJob}
                disabled={busy || !hasJob}
                onClick={() => setAttachJob((v) => !v)}
                title={hasJob ? tc("job_attach", { words: jobWords }) : tc("job_none")}
                className="flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50 aria-pressed:bg-primary/10 aria-pressed:text-primary"
              >
                <Paperclip className="size-3" />
                {hasJob ? (attachJob ? tc("job_attached", { words: jobWords }) : tc("job_not_sent")) : tc("job_none")}
              </button>
            ) : (
              <span className="flex shrink-0 items-center gap-1 px-1.5 py-0.5">
                <Paperclip className="size-3" />
                {jobDescription.trim() ? tc("job_attached", { words: jobWords }) : tc("job_required")}
              </span>
            )}
            {action.kind !== "ats-check" && (
              <IconButton
                label={tc("preview_toggle")}
                aria-pressed={previewOpen}
                onClick={() => setPreviewOpen((v) => !v)}
                className="ml-auto size-6"
              >
                <Eye className="size-3.5" />
              </IconButton>
            )}
          </div>
          <div className="flex min-w-0 px-1.5 pt-0.5">{scopeSelect}</div>
          {preview && (
            <div className="mx-2 mt-1.5 max-h-56 overflow-auto rounded-lg border border-divider bg-background/60 p-2">
              <SnapshotDetails snapshot={preview} />
            </div>
          )}

          {action.primaryField === "job" ? jobField : instructionField}
          {action.secondaryField === "instruction" && <div className="mx-3 border-t border-divider/70" />}
          {action.secondaryField === "instruction" && instructionField}

          <PromptInputToolbar data-tour="assistant-context" className="justify-start">
            {intentSelect}
            <ModelSelect compact model={model} onModelChange={onModelChange} disabled={busy} />
            <div className="ml-auto flex shrink-0 items-center">
              {busy ? (
                <IconButton label={tl("btn_cancel")} variant="secondary" size="sm" className="rounded-full text-foreground" onClick={onCancel}>
                  <Square className="size-3 fill-current" />
                </IconButton>
              ) : (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        onClick={() => void submit()}
                        aria-disabled={!action.canSubmit}
                        aria-label={tc(`action_${action.label}`)}
                        aria-keyshortcuts={shortcutAria("submitAssistant", platform)}
                        className="grid size-7 place-items-center rounded-full bg-primary text-primary-foreground transition-opacity hover:opacity-90 aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
                      >
                        <ArrowUp className="size-4" />
                      </button>
                    }
                  />
                  <TooltipContent>
                    {tc(`action_${action.label}`)}
                    <span className="opacity-70">· {blockerText ?? shortcut}</span>
                  </TooltipContent>
                </Tooltip>
              )}
            </div>
          </PromptInputToolbar>
        </PromptInput>

        <div className="flex min-h-4 items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
          {keyMissing && action.kind !== "ats-check" ? (
            <button type="button" onClick={onOpenKeys} className="text-left font-medium text-warning underline-offset-2 hover:underline">
              {te("missing_key")} {tw("open_ai_keys")}
            </button>
          ) : (
            <span>{blockerText ?? tc("hint_shortcut", { shortcut })}</span>
          )}
          {/* Intentional cross-document shortcut, labelled as such */}
          {!busy && hasJob && (doc === "cv" || doc === "letter") && (
            <button
              type="button"
              className="shrink-0 underline-offset-2 hover:text-foreground hover:underline"
              onClick={() => onSecondary(doc === "cv" ? "generate-letter" : "adapt-cv")}
            >
              {doc === "cv" ? tc("secondary_letter_short") : tc("secondary_adapt_short")}
            </button>
          )}
        </div>
      </div>
      </>}
    </div>
  );
}

const PURPOSE_OF: Record<AIRequestSnapshot["kind"], string> = {
  "adapt-cv": "cv-adapt",
  "refine-cv": "cv-edit",
  "generate-letter": "letter-draft",
  "refine-letter": "letter-edit",
  "ats-check": "ats",
};

// ─── Sent / reply messages ─────────────────────────────────────────────────

function SnapshotDetails({ snapshot }: { snapshot: AIRequestSnapshot }) {
  const tc = useTranslations("Composer");
  return (
    <div className="flex flex-col gap-1.5">
      {snapshot.instruction && <Block label={tc("sent_instruction")}>{snapshot.instruction}</Block>}
      {snapshot.job && <Block label={tc("sent_job", { words: String(wordCount(snapshot.job)) })} collapsible>{snapshot.job}</Block>}
      {snapshot.content && <Block label={tc("sent_content")} collapsible mono>{snapshot.content}</Block>}
      <p className="text-xs text-muted-foreground">
        {tc("sent_model", { model: getModelName(snapshot.model) })} · {tc("sent_private")}
      </p>
    </div>
  );
}

function Block({ label, children, collapsible, mono }: { label: string; children: string; collapsible?: boolean; mono?: boolean }) {
  const body = (
    <div className={cn("mt-0.5 max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/60 px-2 py-1.5 text-xs text-foreground/90", mono && "font-mono text-xs")}>
      {children}
    </div>
  );
  return collapsible ? (
    <details>
      <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">{label}</summary>
      {body}
    </details>
  ) : (
    <div>
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      {body}
    </div>
  );
}

function useCopy() {
  const te = useTranslations("Errors");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  return {
    copied,
    copy: (text: string) => {
      void copyText(text).then((ok) => (ok ? setCopied(true) : toast.error(te("clipboard_failed"))));
    },
  };
}

function SentMessage({ snapshot, onReuse }: { snapshot: AIRequestSnapshot; onReuse?: () => void }) {
  const tc = useTranslations("Composer");
  const [open, setOpen] = useState(false);
  const { copied, copy } = useCopy();
  const text = snapshot.instruction ?? snapshot.job ?? "";
  return (
    <Message from="user">
      <span className="px-1 text-xs text-muted-foreground">
        {tc(`action_${snapshot.label}`)} · {snapshot.scopeLabel}
      </span>
      <MessageContent from="user">
        {snapshot.instruction ? (
          <p className="whitespace-pre-wrap">{snapshot.instruction}</p>
        ) : (
          <p className="line-clamp-3 whitespace-pre-wrap text-muted-foreground">{snapshot.job ?? tc("job_not_sent")}</p>
        )}
        <p className="mt-1 text-xs text-muted-foreground">
          {snapshot.job ? tc("job_attached", { words: String(wordCount(snapshot.job)) }) : tc("job_not_sent")}
        </p>
      </MessageContent>
      <MessageFooter className="mr-[-0.25rem] ml-0 justify-end">
        {text && (
          <IconButton label={copied ? tc("copied") : tc("copy")} onClick={() => copy(text)}>
            {copied ? <Check /> : <Copy />}
          </IconButton>
        )}
        {onReuse && (
          <IconButton label={tc("reuse")} onClick={onReuse}>
            <CornerUpLeft />
          </IconButton>
        )}
        <IconButton label={tc("what_was_sent")} aria-pressed={open} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <Info />
        </IconButton>
      </MessageFooter>
      {open && (
        <div className="w-full rounded-lg border border-divider p-2">
          <SnapshotDetails snapshot={snapshot} />
        </div>
      )}
    </Message>
  );
}

/** The recovery of a failed request; a retry waits for a verified Retry-After. */
function RecoveryButton({ recovery }: { recovery: NonNullable<AIReply["recovery"]> }) {
  const tc = useTranslations("Composer");
  const [now, setNow] = useState(() => Date.now());
  const waitUntil = recovery.retryAt ?? 0;
  const remaining = Math.max(0, Math.ceil((waitUntil - now) / 1000));
  useEffect(() => {
    if (waitUntil <= Date.now()) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [waitUntil]);
  return (
    <div>
      <Button size="xs" variant="outline" className="rounded-md" disabled={remaining > 0} onClick={recovery.run}>
        {recovery.action === "check_key" ? <KeyRound /> : <RotateCcw />}
        {remaining > 0 ? tc("retry_in", { seconds: remaining }) : recovery.label}
      </Button>
    </div>
  );
}

function ReplyMessage({ item, actions }: { item: Extract<ChatItem, { role: "assistant" }>; actions: React.ReactNode }) {
  const tc = useTranslations("Composer");
  const formatMonths = useFormatMonths();
  const [open, setOpen] = useState(false);
  const { copied, copy } = useCopy();
  const r = item.reply;
  if (r.status === "pending") {
    return (
      <Message from="assistant">
        <MessageContent from="assistant">
          <p className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="size-3.5 shrink-0 animate-spin" />
            <Shimmer>{r.text}</Shimmer>
          </p>
        </MessageContent>
      </Message>
    );
  }
  const discrepancies = r.experience?.discrepancies ?? [];
  const hasDetails = !!(r.trace || r.experience || discrepancies.length || (r.guard && (r.guard.figures || r.guard.skills || r.guard.durations.length)));
  const copyText = r.changes?.length ? r.changes.map((c) => c.after).join("\n\n") : r.text;
  return (
    <Message from="assistant">
      <MessageContent from="assistant" tone={r.status === "error" ? "error" : "default"} className="flex flex-col gap-2">
        <p className={cn("flex gap-1.5", (r.status === "cancelled" || r.status === "stale") && "text-muted-foreground")}>
          {r.status === "error" && <CircleAlert className="mt-0.5 size-3.5 shrink-0" />}
          <span>{r.text}</span>
        </p>
        {r.status === "error" && r.recovery && <RecoveryButton recovery={r.recovery} />}
        {r.status === "error" && r.details && <ErrorDetails lines={Array.isArray(r.details) ? r.details : [r.details]} />}
        {r.status !== "error" && r.details && (
          <ul className="list-disc pl-4 text-xs text-muted-foreground">
            {(Array.isArray(r.details) ? r.details : [r.details]).map((d, i) => <li key={i}>{d}</li>)}
          </ul>
        )}
        {r.status === "question" && <p className="text-xs text-muted-foreground">{tc("reply_question_hint")}</p>}

        {r.changes && r.changes.length > 0 && (
          <div className="flex flex-col gap-1.5">
            {r.changes.map((c, i) => (
              <div key={i} className="overflow-hidden rounded-lg border border-divider text-xs">
                <div className="border-b border-divider bg-muted/40 px-2.5 py-1.5">
                  <p className="text-xs font-medium text-muted-foreground">{tc("review_before")}</p>
                  <p className="max-h-32 overflow-auto whitespace-pre-wrap text-muted-foreground line-through decoration-muted-foreground/40">{c.before || "—"}</p>
                </div>
                <div className="px-2.5 py-1.5">
                  <p className="text-xs font-medium text-primary">{tc("review_after")}</p>
                  <p className="max-h-44 overflow-auto whitespace-pre-wrap">{c.after}</p>
                </div>
              </div>
            ))}
          </div>
        )}
        {r.review && (
          r.review.state === "open" ? (
            <div className="flex gap-1">
              <Button size="xs" onClick={r.review.apply} className="rounded-md">
                <Check /> {tc("review_apply")}
              </Button>
              <Button size="xs" variant="ghost" onClick={r.review.discard} className="rounded-md text-muted-foreground">
                <X /> {tc("review_discard")}
              </Button>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">{tc(`review_state_${r.review.state}`)}</p>
          )
        )}
      </MessageContent>

      {r.status !== "cancelled" && (
        <MessageFooter>
          {copyText && (
            <IconButton label={copied ? tc("copied") : tc("copy")} onClick={() => copy(copyText)}>
              {copied ? <Check /> : <Copy />}
            </IconButton>
          )}
          {hasDetails && (
            <IconButton label={tc("reply_details")} aria-pressed={open} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
              <Info />
            </IconButton>
          )}
          {r.status === "success" && actions}
        </MessageFooter>
      )}

      {open && hasDetails && (
        <div className="flex w-full flex-col gap-1 rounded-lg border border-divider p-2 text-xs text-muted-foreground">
          {r.trace && (
            <p>
              {r.trace.fellBack && r.trace.requestedModel
                ? tc("trace_fallback", { model: getModelName(r.trace.model), requested: getModelName(r.trace.requestedModel) })
                : tc("trace_model", { model: getModelName(r.trace.model) })}
            </p>
          )}
          {r.guard && r.guard.figures > 0 && <p>{tc("guard_figures", { count: String(r.guard.figures) })}</p>}
          {r.guard && r.guard.skills > 0 && <p>{tc("guard_skills", { count: String(r.guard.skills) })}</p>}
          {r.guard?.durations.map((d, i) => (
            <p key={i}>{d.replacement ? tc("guard_duration_fixed", { claim: d.claim, replacement: d.replacement }) : tc("guard_duration_removed", { claim: d.claim })}</p>
          ))}
          {r.experience && (
            <p>
              {r.experience.status === "none"
                ? tc("exp_none")
                : r.experience.status === "exact"
                  ? tc("exp_exact", { duration: formatMonths(r.experience.months), asOf: r.experience.asOf })
                  : tc("exp_range", { min: formatMonths(r.experience.months), max: formatMonths(r.experience.upperMonths), asOf: r.experience.asOf })}
            </p>
          )}
          {discrepancies.map((d, i) => (
            <p key={i} className="text-warning">{tc(`exp_discrepancy_${d.state === "contradicted" ? "contradicted" : "unproven"}`, { claim: d.text })}</p>
          ))}
        </div>
      )}
    </Message>
  );
}
