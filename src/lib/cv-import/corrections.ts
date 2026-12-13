export interface Correction { before: string; after: string }

// Restrict proposals to unique, short spans. Never rewrite contacts or numbers.
export function safeCorrections(text: string, edits: Correction[]) {
  const ranges: [number, number][] = [];
  return edits.filter(({ before, after }) => {
    const i = text.indexOf(before);
    const end = i + before.length;
    if (i < 0 || i !== text.lastIndexOf(before) || before === after || !after.trim() ||
        ranges.some(([a, b]) => i < b && end > a)) return false;
    const line = text.slice(text.lastIndexOf("\n", i) + 1, end + text.slice(end).split("\n")[0].length);
    if (/@|https?:|www\.|\d/.test(line) || /[<>\d@]|https?:|www\./.test(after)) return false;
    const normalize = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\s\p{M}\p{P}]/gu, "");
    const a = normalize(before), b = normalize(after);
    if (!a || !b || Math.abs(a.length - b.length) > 2) return false;
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let j = 0; j < a.length; j++) {
      const next = [j + 1];
      for (let k = 0; k < b.length; k++)
        next.push(Math.min(next[k] + 1, row[k + 1] + 1, row[k] + Number(a[j] !== b[k])));
      row = next;
    }
    if (row[b.length] > Math.min(3, Math.ceil(a.length / 5))) return false;
    ranges.push([i, end]);
    return true;
  });
}
