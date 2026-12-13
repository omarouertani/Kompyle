import { Parser } from "htmlparser2";
import { odtContent } from "./docx-text";
import { appendLinks } from "./limits";

// Streaming parser only. Never attach imported markup to a browser document.
export function markupText(input: string, odt = false) {
  let hidden = 0, paragraph = 0, text = "";
  const links: string[] = [];
  const block = /^(p|div|section|article|li|tr|h[1-6]|header|footer|text:p|text:h)$/;
  const parser = new Parser({
    onopentag(name, attrs) {
      if (hidden || /^(head|script|style|noscript|template|svg|office:annotation|text:tracked-changes)$/.test(name) || "hidden" in attrs) {
        hidden++;
        return;
      }
      if (name === "text:p" || name === "text:h") paragraph++;
      if (block.test(name) || name === "br" || name === "text:line-break") text += "\n";
      if (name === "text:s" || name === "text:tab") text += " ";
      const url = name === "a" ? attrs.href : name === "text:a" ? attrs["xlink:href"] : "";
      if (url && links.length < 100) links.push(url);
    },
    onclosetag(name) {
      if (hidden) { hidden--; return; }
      if (name === "text:p" || name === "text:h") paragraph--;
      if (block.test(name)) text += "\n";
      if (name === "td") text += "\t";
    },
    ontext(value) {
      if (!hidden && (!odt || paragraph)) text += odt ? value : value.replace(/\s+/g, " ");
    },
  }, { xmlMode: odt, decodeEntities: true });
  parser.end(input);
  return appendLinks(text.replace(/\n[ \t\n]+/g, "\n"), links);
}

export function rtfText(input: string) {
  if (!input.startsWith("{\\rtf")) throw Error("RTF");
  const decoder = new TextDecoder("windows-1252");
  let state = { skip: false, uc: 1 };
  const stack: typeof state[] = [];
  let out = "", fallback = 0;
  const tokens = /[{}]|\\(?:'([\da-f]{2})|([a-z]+)(-?\d+)? ?|(.))|[^{}\\\r\n]+/gi;
  let match;
  while ((match = tokens.exec(input))) {
    const [raw, hex, word, arg, symbol] = match;
    if (raw === "{") {
      if (stack.length >= 256) throw Error("RTF");
      stack.push(state);
      state = { ...state };
    } else if (raw === "}") {
      state = stack.pop() ?? state;
    } else if (word === "bin") {
      tokens.lastIndex += Math.max(0, Number(arg) || 0);
    } else if (symbol === "*" || /^(fonttbl|colortbl|stylesheet|info|pict|object|fldinst|listtable|datastore|deleted|generator)$/.test(word)) {
      state.skip = true;
    } else if (!state.skip) {
      if (word === "uc") state.uc = Number(arg);
      else if (word === "u") { out += String.fromCharCode(Number(arg)); fallback = state.uc; }
      else if (/^(par|line|row|page)$/.test(word)) out += "\n";
      else if (/^(tab|cell)$/.test(word)) out += "\t";
      else if (/^(emdash|endash)$/.test(word)) out += "–";
      else if (word === "bullet") out += "• ";
      else if (!word) {
        const literal = hex ? decoder.decode(Uint8Array.of(parseInt(hex, 16))) : symbol === "~" ? " " : symbol || raw;
        out += literal.slice(fallback);
        fallback = Math.max(0, fallback - literal.length);
      }
    }
  }
  return out;
}

type RecordData = Record<string, unknown>;
const string = (v: unknown) => typeof v === "string" ? v.trim() : "";
const rows = (v: unknown): RecordData[] => Array.isArray(v) ? v.filter(r => r && typeof r === "object") : [];
const list = (v: unknown) => Array.isArray(v) ? v.map(string).filter(Boolean) : [];

export function resumeText(data: RecordData) {
  const b = data.basics as RecordData;
  if (!b || typeof b !== "object") throw Error("JSON Resume");
  const loc = b.location as RecordData | undefined;
  const lines = [b.name, b.label, b.email, b.phone, loc?.city, loc?.region, loc?.countryCode, b.url,
    ...rows(b.profiles).map(p => p.url), b.summary && "Summary", b.summary];
  for (const [key, title] of Object.entries({
    work: "Experience", education: "Education", skills: "Skills", languages: "Languages",
    projects: "Projects", volunteer: "Volunteering", certificates: "Certifications", awards: "Awards",
    publications: "Publications", interests: "Interests", references: "References",
  })) {
    const items = rows(data[key]);
    if (!items.length) continue;
    lines.push("", title);
    for (const r of items) {
      const label = [r.position, r.studyType, r.area, r.language, r.name, r.title, r.organization,
        r.institution, r.publisher, r.issuer, r.awarder, r.location, r.level, r.fluency].map(string).filter(Boolean);
      const dates = [r.startDate, r.endDate, r.date, r.releaseDate].map(string).filter(Boolean);
      lines.push([...label, ...dates].join(" – "), r.url, r.summary, r.description, r.reference, r.score,
        list(r.keywords).join(", "), ...list(r.courses), ...list(r.highlights).map(h => "• " + h));
    }
  }
  return lines.map(string).filter(Boolean).join("\n");
}

export async function readDocument(file: File, kind: "odt" | "html" | "json" | "rtf") {
  if (kind === "odt") return markupText(await odtContent(await file.arrayBuffer()), true);
  if (kind === "rtf") return rtfText(new TextDecoder("windows-1252").decode(await file.arrayBuffer()));
  const raw = await file.text();
  return kind === "html" ? markupText(raw) : resumeText(JSON.parse(raw));
}
