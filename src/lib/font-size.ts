/** Font size typed by the user, in pt: "10,5", "10.5" and "10.5 pt" all mean
 *  10.5. Returns null for anything else (the caller restores the last valid size). */
export function parseFontSize(raw: string): number | null {
  const s = raw.trim().replace(/\s*pt$/i, "").replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const v = Number(s);
  return Number.isFinite(v) && v > 0 ? v : null;
}
