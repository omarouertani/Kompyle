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

/** Show only complete JSON escapes. Final validation stays on the server. */
export function previewAnswer(raw: string): string {
  const match = /(?:^|[{,])\s*"answer"\s*:\s*"((?:[^"\\]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*)/.exec(raw);
  if (!match) return "";
  try { return JSON.parse('"' + match[1] + '"'); } catch { return ""; }
}
