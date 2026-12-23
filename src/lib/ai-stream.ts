/** Decode UTF-8 across arbitrary network chunks. */
export async function* lines(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        break;
      }
      const rows = (buffer + decoder.decode(value, { stream: true })).split(/\r?\n/);
      buffer = rows.pop()!;
      for (const row of rows) if (row) yield row;
    }
    if (buffer) yield buffer;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

/** A provider stopped before the end of its answer (length limit or dropped stream). */
export class IncompleteAnswerError extends Error {
  readonly text: string;
  constructor(text: string) {
    super("Incomplete answer");
    this.name = "IncompleteAnswerError";
    this.text = text;
  }
}

/** Some reasoning models print their thoughts at the start of the answer. */
export const stripThinking = (text: string) => text.replace(/^\s*<think>[\s\S]*?(?:<\/think>\s*|$)/i, "");

/** True for a structured reply, even while it is still streaming. */
export const looksLikeJson = (text: string) => /^\s*(?:`{3}(?:json)?\s*)?\{/i.test(text);

/** Plain chat text follows the same validation path as structured replies. */
export const wrapAnswer = (text: string) => looksLikeJson(text) ? text : JSON.stringify({ answer: text });

/** Drop a last word that may be cut in half, so the continuation starts on a clean word. */
export const wholeWords = (text: string) => text.replace(/\S+$/, "") || text;

/** Append a continuation. Models often repeat the last words they were given. */
export function joinAnswer(kept: string, next: string) {
  if (!kept) return next;
  const start = next.trimStart();
  for (let size = Math.min(400, kept.length, start.length); size >= 8; size--) {
    if (kept.trimEnd().endsWith(start.slice(0, size).trimEnd())) return kept.trimEnd() + start.slice(start.slice(0, size).trimEnd().length);
  }
  return kept + (/\s$/.test(kept) ? start : next);
}

/** Show only complete JSON escapes. Final validation stays on the server. */
export function previewAnswer(raw: string): string {
  const match = /(?:^|[{,])\s*"answer"\s*:\s*"((?:[^"\\]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*)/.exec(raw);
  if (!match) return "";
  try { return JSON.parse('"' + match[1] + '"'); } catch { return ""; }
}
