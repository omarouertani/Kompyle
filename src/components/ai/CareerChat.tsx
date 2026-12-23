"use client";

import { Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { AIProvider, CVData, CoverLetterData } from "@/types/cv";
import { ArrowUp, BotMessageSquare, Briefcase, Check, ShieldCheck, WandSparkles, Copy, Eye, FilePenLine, FileText, History, Languages, Loader2, Mail, RotateCcw, Sparkles, Square, SquarePen, X } from "@/components/icons";
import { Conversation } from "@/components/ai-elements/conversation";
import { PromptInput, PromptInputTextarea, PromptInputToolbar } from "@/components/ui/prompt-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { EmailDraft } from "./EmailDraft";
import { ModelSelect } from "./ModelSelect";
import { useProviderNames } from "@/hooks/use-ai-provider-config";
import { useErrorText } from "@/hooks/use-error-text";
import { aiBackups } from "@/lib/ai-fallback";
import { getModelName } from "@/lib/ai-models";
import { cvGroundingText } from "@/lib/ai-scope";
import { lines } from "@/lib/ai-stream";
import { ApiError, apiErrorFromBody, readApiError } from "@/lib/api-error";
import { copyText } from "@/lib/clipboard";
import { stripHtml } from "@/utils/strip-html";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { isSmallTalk, modes, tones, settings, replySchema, recentHistory, targetsFor, applySuggestion, type Mode, type Reply } from "@/lib/career-assistant";

import { sameDocument } from "@/lib/document-history";
import { compactTurn, readChats, writeChats, type Archive, type Session, type Turn } from "@/lib/chat-history";

import type { AIActionKind } from "@/lib/ai-action";

const icons = { "adapt-cv": WandSparkles, "refine-cv": FilePenLine, "generate-letter": Mail, "refine-letter": FilePenLine, "ats-check": ShieldCheck, chat: BotMessageSquare, interview: Briefcase, email: Mail, translate: Languages, suggest: Sparkles };
export interface ChatProps {
  cv: CVData; letter: CoverLetterData | null; versionLabel: string;
  jobDescription: string; onJobDescriptionChange: (text: string) => void;
  provider: AIProvider; model: string; onModelChange: (id: string) => void;
  apiKey?: string; onOpenKeys: () => void; busy: boolean;
  onTranslate: () => void;
  onEditCV: (cv: CVData) => void;
  onEditLetter: (letter: CoverLetterData) => void;
}

function Choice({ value, items, label, change, disabled }: {
  value: string; items: readonly string[]; label: string; change: (value: string) => void; disabled: boolean;
}) {
  const t = useTranslations("Coach");
  return <Select value={value} disabled={disabled} items={Object.fromEntries(items.map(k => [k, t(k)]))}
    onValueChange={v => v && change(v)}>
    <SelectTrigger size="xs" aria-label={label} className="max-w-full"><SelectValue /></SelectTrigger>
    <SelectContent side="top">{items.map(k => <SelectItem key={k} value={k}>{t(k)}</SelectItem>)}</SelectContent>
  </Select>;
}

function fresh(id: number, mode: Mode, locale: string, letter: boolean): Session {
  const option = mode === "translate" ? (locale === "fr" ? "en" : "fr")
    : mode === "suggest" && letter ? "letter" : settings[mode][0];
  return { id, mode, option, draft: "", turns: [], tone: "professional", attachCV: mode !== "translate", attachJob: false, includeHistory: true };
}

type Props = ChatProps & { prepareInterview: boolean; onInterviewReady: () => void; letterView: boolean; storageKey: string;
  header: ReactNode;
  selected: AIActionKind | null;
  selectAction: (action: AIActionKind | null) => void;
  composer: (menu: ReactNode) => ReactNode;
  documents: { id: string; key: string; status: string; content: ReactNode }[];
  onRemoveRequests: (ids: string[]) => void;
};

export function CareerChat(props: Props) {
  const [initialKey] = useState(props.storageKey);
  const [loaded, setLoaded] = useState<{ archive: Archive | null; failed: boolean }>();
  useEffect(() => {
    let stale = false;
    readChats(initialKey).then(
      archive => { if (!stale) setLoaded({ archive, failed: false }); },
      () => { if (!stale) setLoaded({ archive: null, failed: true }); },
    );
    return () => { stale = true; };
  }, [initialKey]);
  if (!loaded) return <Loader2 className="m-auto animate-spin" />;
  return <ChatWorkspace {...props} {...loaded} initialKey={initialKey} />;
}

// A first save moves a draft. A new adaptation copies only the active chat.
function isNewVersion(from: string, to: string) {
  return !sameDocument(from, to) && !(from.startsWith("sample:") && to.startsWith("row:"));
}

function ChatWorkspace(props: Props & { archive: Archive | null; failed: boolean; initialKey: string }) {
  const { cv, letter, versionLabel, apiKey, provider, model, jobDescription, onJobDescriptionChange, onModelChange } = props;
  const locale = useLocale();
  const tw = useTranslations("Workspace");
  const t = useTranslations("Coach");
  const tc = useTranslations("Composer");
  const te = useTranslations("AIErrors");
  const describe = useErrorText();
  const destinations = useProviderNames(provider);
  const [sessions, setSessions] = useState<Session[]>(() => props.archive?.sessions.map(s => ({
    ...s, turns: s.turns.map(turn => ({ ...turn, mode: turn.mode ?? s.mode })),
  })) ?? [fresh(0, "chat", locale, false)]);
  const [active, setActive] = useState(props.archive?.active ?? 0);
  const [archiveKey, setArchiveKey] = useState(props.initialKey);
  if (archiveKey !== props.storageKey) {
    setArchiveKey(props.storageKey);
    if (isNewVersion(archiveKey, props.storageKey)) {
      setSessions(sessions.filter(s => s.id === active));
    }
  }
  const [storageError, setStorageError] = useState(props.failed);
  const previous = useRef({ key: props.initialKey, sessions, active });
  useEffect(() => {
    if (props.failed) return;
    const old = previous.current;
    const storageKey = props.storageKey;
    if (old.sessions === sessions && old.active === active && old.key === storageKey) return;
    const save = () => {
      previous.current = { key: storageKey, sessions, active };
      const data = sessions.some(s => s.turns.length || s.draft.trim() || s.otherDraft?.trim()) ? { sessions, active } : null;
      void writeChats(storageKey, data, isNewVersion(old.key, storageKey) ? undefined : old.key).then(() => setStorageError(false), () => setStorageError(true));
    };
    const typing = old.key === storageKey && old.active === active && old.sessions.length === sessions.length &&
      sessions.some((s, i) => s.draft !== old.sessions[i].draft && s.turns === old.sessions[i].turns);
    if (!typing) { save(); return; }
    const timer = setTimeout(save, 300);
    window.addEventListener("pagehide", save, { once: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pagehide", save);
    };
  }, [active, sessions, props.storageKey, props.failed]);
  const [historyOpen, showHistory] = useState(false);
  const [preview, showPreview] = useState(false);
  const [attempt, setAttempt] = useState("");
  const [partialAnswer, setPartialAnswer] = useState("");
  const [interrupted, setInterrupted] = useState<{ prompt: string; text: string }>();
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const key = useRef(Math.max(0, ...sessions.map(s => s.id)));
  const messageId = useRef(Math.max(0, ...sessions.flatMap(s => s.turns.map(turn => turn.id))));
  const request = useRef<AbortController | null>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const focus = () => requestAnimationFrame(() => {
    if (editor.current?.getClientRects().length) editor.current.focus({ preventScroll: true });
  });
  useEffect(() => () => request.current?.abort(), []);

  const session = sessions.find(s => s.id === active)!;
  const { mode, option, turns, draft, attachCV, attachJob, tone } = session;
  // Keep full document snapshots in memory. Anchor both halves of each request
  // to the last completed chat turn, even while a review is being updated.
  const [anchors, setAnchors] = useState<Record<string, { session: number; after: number }>>({});
  if (props.documents.some(d => !anchors[d.id])) {
    const next = { ...anchors };
    for (const d of props.documents) next[d.id] ??= { session: active, after: turns.at(-1)?.id ?? -1 };
    setAnchors(next);
  }
  const docsFor = (id: number) => props.documents.filter(d => anchors[d.id]?.session === id);
  const docs = docsFor(active);
  const renderDocs = (after: number) => docs.filter(d => {
    const anchor = anchors[d.id].after;
    return anchor === after || (after === -1 && anchor < (turns[0]?.id ?? 0));
  }).map(d => <Fragment key={d.key}>{d.content}</Fragment>);
  const selected = props.selected ?? mode;
  const Icon = icons[selected];
  const busy = props.busy || !!pending;
  const patch = (values: Partial<Session>) => setSessions(list => list.map(s => s.id === active ? { ...s, ...values } : s));
  const open = (id: number) => {
    props.selectAction(null);
    setActive(id);
    showHistory(false);
    showPreview(false);
    setInterrupted(undefined);
    setError("");
    focus();
  };
  const start = (kind: Mode, withJob = false) => {
    const next = fresh(++key.current, kind, locale, props.letterView && !!letter);
    next.attachJob = withJob && !!jobDescription.trim();
    const retained = sessions.filter(s => s.turns.length || s.draft.trim() || s.otherDraft?.trim() || docsFor(s.id).length);
    if (retained.length >= 12) props.onRemoveRequests(docsFor(retained[11].id).map(d => d.id));
    setSessions([next, ...retained.slice(0, 11)]);
    open(next.id);
  };
  useEffect(() => {
    if (!props.prepareInterview || busy) return;
    const timer = window.setTimeout(() => {
      start("interview", true);
      showPreview(true);
      props.onInterviewReady();
    }, 0);
    return () => window.clearTimeout(timer);
  });
  const choose = (kind: Mode | AIActionKind) => {
    showPreview(false);
    setInterrupted(undefined);
    setError("");
    if (modes.some(m => m === kind)) {
      props.selectAction(null);
      if (mode !== kind) {
        const defaults = fresh(active, kind as Mode, locale, props.letterView && !!letter);
        const switchingTranslation = kind === "translate" || mode === "translate";
        patch({ mode: defaults.mode, option: defaults.option, ...(switchingTranslation && {
          draft: session.otherDraft ?? "", otherDraft: draft,
        }) });
      }
      focus();
    } else props.selectAction(kind as AIActionKind);
  };
  const labels = {
    chat: t("discussion"), "adapt-cv": tc("action_adapt_cv"), "refine-cv": tc("action_edit_cv"),
    "generate-letter": tc("intent_draft"), "refine-letter": tc("intent_revise"),
    "ats-check": tc("action_analyze_cv"), interview: t("interview"), email: t("email"),
    translate: t("translate"), suggest: t("suggest"),
  };
  const actionMenu = (
    <Select value={selected} disabled={busy} items={labels} onValueChange={v => v && choose(v)}>
      <SelectTrigger size="xs" aria-label={t("tool")} className="max-w-[54%] shrink-0">
        <Icon className="size-3.5 text-primary" /><SelectValue />
      </SelectTrigger>
      <SelectContent side="top" align="start" alignItemWithTrigger={false} className="min-w-52">
        {(Object.keys(labels) as (keyof typeof labels)[]).map(k => {
          if (k === "refine-letter" && !letter) return null;
          const Tool = icons[k];
          return <SelectItem key={k} value={k}><Tool className="size-4" />{labels[k]}</SelectItem>;
        })}
      </SelectContent>
    </Select>
  );
  const remove = (id: number) => {
    props.onRemoveRequests(docsFor(id).map(d => d.id));
    const rest = sessions.filter(s => s.id !== id);
    if (!rest.length) rest.push(fresh(++key.current, "chat", locale, false));
    setSessions(rest);
    if (id === active) open(rest[0].id);
  };
  const targets = mode === "suggest" ? targetsFor(cv, letter, option) : [];
  const fields = targets.map(target => stripHtml(target.before).trim());
  const cvText = useMemo(() => cvGroundingText(cv), [cv]);
  const context = attachCV && mode !== "translate" ? cvText.slice(0, 18000) : "";
  const job = attachJob && mode !== "translate" ? jobDescription.trim().slice(0, 12000) : "";
  const shared = turns.filter(turn => (turn.mode ?? mode) !== "translate" &&
    (mode !== "interview" || (turn.mode ?? mode) === "interview"));
  const history = mode === "translate" || !session.includeHistory ? [] : recentHistory(shared.map(turn => ({
    prompt: turn.prompt, answer: [turn.reply.subject, turn.reply.answer].filter(Boolean).join("\n"),
  })));
  const fallback = mode === "suggest" ? t("suggest_prompt") : mode === "interview" && !shared.length ? t("begin") : "";
  const prompt = draft.trim() || fallback;
  const debriefWithoutContext = mode === "interview" && history.length < 2 && prompt === t("debrief_prompt");
  const canSend = !busy && !debriefWithoutContext && !!prompt && (mode !== "suggest" || !!fields.length);
  const send = async () => {
    if (!canSend || request.current) return;
    if (!apiKey) { props.onOpenKeys(); return; }
    const controller = request.current = new AbortController();
    let excerpt = "";
    setPending(prompt);
    setInterrupted(undefined);
    setError("");
    showPreview(false);
    try {
      const greeting = mode === "chat" && isSmallTalk(prompt);
      const response = await fetch("/api/assistant", {
        method: "POST", headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" }, signal: controller.signal,
        body: JSON.stringify({ provider, model, apiKey, locale, mode, option, tone, prompt,
          document: greeting ? "" : context, job: greeting ? "" : job, fields, history: greeting ? [] : history, backups: aiBackups(provider) }),
      });
      const result = await readReply(response, text => {
        // A failed attempt resets the live preview before the next model.
        // Remember its last text without joining different models' answers.
        if (text.trim()) excerpt = text;
        setPartialAnswer(text);
      }, setAttempt);
      if (controller.signal.aborted) return;
      if (result.suggestions?.some(edit => !targets[edit.index])) throw new ApiError("invalid_response");
      patch({ turns: [...turns, compactTurn({ mode, prompt, reply: result, targets, model: result.model, id: ++messageId.current })].slice(-24), draft: "" });
    } catch (e) {
      if (!controller.signal.aborted) {
        if (excerpt) setInterrupted({ prompt, text: excerpt });
        setError(describe(e).message);
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setAttempt("");
        setPartialAnswer("");
        setPending("");
        if (document.activeElement === document.body) focus();
      }
    }
  };

  const decide = (turn: Turn, index: number, after?: string) => {
    if (after) {
      const change = applySuggestion(cv, letter, turn.targets[index], after);
      if (!change) { toast.error(t("stale")); return; }
      if (change.cv) props.onEditCV(change.cv);
      if (change.letter) props.onEditLetter(change.letter);
    }
    patch({ turns: turns.map(item => item === turn ? { ...turn, decisions: { ...turn.decisions, [index]: after ? "accepted" : "dismissed" } } : item) });
  };
  const copy = async (text: string) => (await copyText(text)) ? toast.success(tc("copied")) : toast.error(te("clipboard_failed"));
  const fill = (text: string) => {
    if (text.length > 10000) { toast.error(t("letter_limit")); return; }
    patch({ draft: text });
    focus();
  };

  if (historyOpen) return <section className="min-h-0 flex-1 overflow-y-auto p-3">
    <div className="flex items-center justify-between">
      <h3 className="text-sm font-semibold">{t("history")}</h3>
      <IconButton label={t("back")} onClick={() => showHistory(false)}><X /></IconButton>
    </div>
    <p className="mb-3 text-xs leading-relaxed text-muted-foreground">{t(storageError ? "storage_error" : "storage_info")}</p>
    {sessions.map(s => <div key={s.id} className={cn("mb-1 flex items-center gap-1 rounded-lg pr-1 hover:bg-muted", s.id === active && "bg-selected")}>
      <button className="min-w-0 flex-1 px-3 py-2 text-left" onClick={() => open(s.id)}>
        <span className="block text-xs text-muted-foreground">{t("discussion")} · {s.turns.length + docsFor(s.id).length / 2}</span>
        <span className="block truncate text-sm">{s.turns[0]?.prompt || s.draft || s.otherDraft || (docsFor(s.id).length ? t("document") : t("new"))}</span>
      </button>
      <IconButton label={t("remove")} onClick={() => remove(s.id)}><X /></IconButton>
    </div>)}
  </section>;

  return <>
    <div className="flex h-12 shrink-0 items-center gap-0.5 px-3">
      <h2 className="mr-auto truncate text-sm font-medium">{tw("assistant")}</h2>
      <IconButton label={t("history")} disabled={busy} onClick={() => showHistory(true)}><History /></IconButton>
      <IconButton label={t("new")} disabled={busy} onClick={() => start("chat")}><SquarePen /></IconButton>
      {props.header}
    </div>
    {storageError && <p role="status" className="px-3 text-xs text-warning">{t("storage_error")}</p>}
    <Conversation key={active} scrollKey={String(turns.at(-1)?.id) + Boolean(pending) + error + partialAnswer.length + docs.map(d => d.key + d.status).join()} className="min-h-16">
      {!turns.length && !docs.length && !pending && !error && <div className="mx-auto max-w-sm space-y-2 py-6 text-center">
        <BotMessageSquare className="mx-auto size-6 text-primary" />
        <h3 className="text-lg font-semibold tracking-tight text-balance">{props.selected ? labels[selected] : t("title_" + mode)}</h3>
        <p className="text-xs leading-relaxed text-pretty text-muted-foreground">{props.selected ? t(props.selected) : t("intro_" + mode)}</p>
      </div>}
      {renderDocs(-1)}
      {turns.map((turn, i) => <Fragment key={turn.id}><article className="space-y-3 text-[13px] leading-relaxed [overflow-wrap:anywhere]">
        <div className="ml-auto max-w-[92%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-selected px-3.5 py-2.5" dir="auto">{turn.prompt}</div>
        <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Sparkles size={14} className="text-primary" />{getModelName(turn.model)}</div>
        {turn.reply.subject ? <EmailDraft subject={turn.reply.subject} answer={turn.reply.answer} disabled={busy}
          onCopy={copy} onSave={draft => patch({ turns: turns.map(item => item === turn
            ? { ...item, reply: { ...item.reply, ...draft } } : item) })} />
          : <div dir="auto" className="whitespace-pre-wrap">{turn.reply.answer}</div>}
        {turn.reply.truncated && <p className="text-xs text-warning">{t("truncated")}</p>}
        {turn.reply.suggestions?.map(({ index, after, reason }) => {
          const target = turn.targets[index];
          const status = turn.decisions?.[index];
          return <div key={index} className="space-y-2 rounded-xl border border-divider bg-elevated p-3 text-xs leading-relaxed">
            <strong>{t(target.kind)}</strong>
            <p className="text-muted-foreground">{reason}</p>
            <div className="space-y-1"><span className="font-medium text-muted-foreground">{t("before")}</span><p>{stripHtml(target.before)}</p></div>
            <div className="space-y-1 rounded-md bg-selected p-2"><span className="font-medium text-primary">{t("after")}</span><p>{after}</p></div>
            {status ? <span className="text-primary">{t(status)}</span> : <div className="flex flex-wrap gap-1">
              <Button size="xs" disabled={busy} onClick={() => decide(turn, index, after)}><Check />{t("apply")}</Button>
              <Button size="xs" variant="ghost" disabled={busy} onClick={() => decide(turn, index)}>{t("skip")}</Button>
              <IconButton label={tc("copy")} onClick={() => copy(after)}><Copy /></IconButton>
            </div>}
          </div>;
        })}
        <div className="flex flex-wrap items-center gap-1">
          <IconButton label={tc("copy")} onClick={() => copy(turn.reply.answer)}><Copy /></IconButton>
          <IconButton label={t("reuse")} disabled={busy} onClick={() => { choose(turn.mode ?? mode); fill(turn.prompt); }}><FilePenLine /></IconButton>
          {!props.selected && mode === "interview" && shared.length >= 2 && history.length < 2 && i === turns.length - 1 && (
            <p className="text-xs text-muted-foreground">{t("debrief_needs_history")}</p>
          )}
          {!props.selected && mode === "interview" && history.length >= 2 && i === turns.length - 1 && <Button variant="outline" size="xs" disabled={busy} onClick={() => fill(t("debrief_prompt"))}>{t("debrief")}</Button>}
        </div>
      </article>{renderDocs(turn.id)}</Fragment>)}
      {pending && <div role="status" className="space-y-3 text-sm">
        <p className="ml-auto max-w-[90%] whitespace-pre-wrap rounded-xl bg-selected p-3 [overflow-wrap:anywhere]">{pending}</p>
        {partialAnswer ? <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{partialAnswer}</p> :
        <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-4 animate-spin" />{attempt ? t("trying_model", { model: getModelName(attempt) }) : t("thinking")}</p>}
      </div>}
      {interrupted && <article className="space-y-3 text-sm [overflow-wrap:anywhere]">
        <p className="ml-auto max-w-[90%] whitespace-pre-wrap rounded-xl bg-selected p-3">{interrupted.prompt}</p>
        <p className="text-xs font-medium text-warning">{t("interrupted")}</p>
        <p dir="auto" className="whitespace-pre-wrap">{interrupted.text}</p>
      </article>}
      {error && <div role="alert" className="space-y-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs">
        <p>{error}</p><Button size="xs" variant="outline" disabled={!canSend} onClick={send}><RotateCcw />{t("retry")}</Button>
      </div>}
    </Conversation>
    {props.selected && !pending ? props.composer(actionMenu) : <div className="assistant-composer chat-composer flex max-h-[60%] shrink-0 flex-col gap-2 overflow-y-auto p-3 pt-1">
      <PromptInput data-tour="composer" className="shrink-0 rounded-2xl bg-elevated">
        {(mode !== "chat" || preview) && <div className="flex flex-wrap items-center gap-1 px-2 pt-2">
          {mode === "translate" && <>
            <Button size="xs" variant="outline" disabled={busy} onClick={props.onTranslate}><FileText />{t("translate_cv")}</Button>
            {letter && <Button size="xs" variant="outline" disabled={busy} onClick={() => fill([letter.subject, letter.salutation, ...letter.paragraphs, letter.signOff].map(stripHtml).join("\n\n"))}><Mail />{t("use_letter")}</Button>}
          </>}
          <Choice value={option} label={t("option_" + mode)} disabled={busy}
            items={settings[mode].filter(k => k !== "letter" || !!letter)} change={option => patch({ option })} />
          {mode === "email" && <Choice value={tone} items={tones} label={t("tone")} disabled={busy} change={v => patch({ tone: v as Session["tone"] })} />}
        </div>}
        {mode !== "translate" && <div className="flex items-center gap-1 px-2 pt-2 text-xs">
          <button className="flex min-w-0 items-center gap-1 rounded-md px-1.5 py-1 text-muted-foreground hover:bg-muted aria-pressed:bg-selected aria-pressed:text-primary" aria-pressed={attachCV} disabled={busy} title={t("context_cv")} onClick={() => patch({ attachCV: !attachCV })}>
            <FileText size={13} className="shrink-0" /><span className="truncate">{attachCV ? versionLabel : t("add_cv")}</span>
          </button>
          <button className="flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-muted-foreground hover:bg-muted aria-pressed:bg-selected aria-pressed:text-primary" aria-pressed={attachJob} disabled={busy}
            onClick={() => { patch({ attachJob: !attachJob }); if (!attachJob) showPreview(true); }}>
            <Briefcase size={13} />{t("job")}{attachJob && <Check size={12} />}
          </button>
          <IconButton label={t("preview")} aria-pressed={preview} className="ml-auto" onClick={() => showPreview(!preview)}><Eye /></IconButton>
        </div>}
        {preview && <div className="mx-2 my-1 max-h-40 space-y-2 overflow-auto rounded-lg border border-divider bg-panel p-2 text-xs leading-relaxed [overflow-wrap:anywhere]">
          <p>{t("privacy", { provider: destinations })}</p>
          {!!turns.length && <Button size="xs" variant="outline" aria-pressed={session.includeHistory} disabled={busy}
            className="max-w-full whitespace-normal" onClick={() => patch({ includeHistory: !session.includeHistory })}>
            {session.includeHistory && <Check />}{t("include_history")}
          </Button>}
          {attachCV && cvText.length > context.length && <p className="text-warning">{t("cv_limit")}</p>}
          {attachJob && jobDescription.trim().length > job.length && <p className="text-warning">{t("job_limit")}</p>}
          {attachJob && <textarea aria-label={t("job")} placeholder={t("paste_job")} value={jobDescription} disabled={busy}
            className="min-h-20 w-full rounded-md border border-input bg-elevated p-2" onChange={e => onJobDescriptionChange(e.target.value)} />}
          {[context, ...fields, ...history.map(h => h.prompt + "\n" + h.answer)].filter(Boolean).map((s,i) => <p className="whitespace-pre-wrap" key={i}>{s}</p>)}
        </div>}
        <PromptInputTextarea data-chat ref={editor} value={pending ? "" : draft} minHeight={68} maxHeight={160} maxLength={10000}
          disabled={busy} placeholder={!props.selected && mode === "interview" && shared.length ? t("answer") : t("placeholder_" + mode)}
          aria-label={t("message")} onChange={e => patch({ draft: e.target.value })}
          onKeyDown={e => {
            if (e.key === "Enter" && !e.shiftKey && !e.repeat && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }} />
        <PromptInputToolbar data-tour="assistant-context" className="justify-start">
          {actionMenu}
          <ModelSelect compact model={model} onModelChange={onModelChange} disabled={busy} />
          {pending ? <IconButton size="sm" className="ml-auto rounded-full" variant="secondary" label={t("stop")} onClick={() => request.current?.abort()}><Square className="fill-current" /></IconButton>
            : <button type="button" disabled={!canSend} aria-label={t("send")} title={t("send")} onClick={send}
                className="ml-auto grid size-7 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60">
                <ArrowUp className="size-4" />
              </button>}
        </PromptInputToolbar>
      </PromptInput>
      {!apiKey ? <button className="text-xs font-medium text-primary hover:underline" onClick={props.onOpenKeys}>{t("configure")}</button> :
        <p className="px-1 text-xs leading-snug text-muted-foreground">{mode === "suggest" ? t(fields.length ? "fields_sent" : "no_fields", { count: fields.length })
          : mode === "translate" ? t("translate_notice") : t("footer", { count: history.length })}</p>}
    </div>}
  </>;
}

async function readReply(response: Response, update: (text: string) => void, onAttempt: (model: string) => void): Promise<Reply & { model: string }> {
  if (!response.ok) throw await readApiError(response);
  let result: unknown;
  if (response.body && response.headers.get("content-type")?.includes("application/x-ndjson")) {
    for await (const line of lines(response.body)) {
      const event = JSON.parse(line);
      if (typeof event.attempt === "string") onAttempt(event.attempt);
      else if (typeof event.preview === "string") update(event.preview);
      else if (event.status === 200) result = event.body;
      else throw apiErrorFromBody(event.body, event.status);
    }
  } else {
    result = await response.json();
  }
  const parsed = replySchema.safeParse(result);
  const model = (result as { model?: unknown })?.model;
  if (!parsed.success || typeof model !== "string") throw new ApiError("invalid_response");
  return { ...parsed.data, model };
}
