const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const fmt = (n: number | undefined) => money.format(n || 0);

export const sum = (list: { amount: number }[]) => list.reduce((a, e) => a + e.amount, 0);

/** #tags: letters, numbers, _ and -, up to 24 chars, lowercased, unique, at most 10 */
export function parseTags(text: string): string[] {
  const out: string[] = []; const re = /#([\p{L}\p{N}_-]{1,24})/gu; let m: RegExpExecArray | null;
  while ((m = re.exec(text || "")) && out.length < 10) { const t = m[1].toLowerCase(); if (!out.includes(t)) out.push(t); }
  return out;
}
/** Note text without its #tags, for display */
export const noteWithoutTags = (note: string) => note.replace(/#[\p{L}\p{N}_-]+/gu, "").replace(/\s+/g, " ").trim();

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
