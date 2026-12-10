// Date helpers. Dates are stored as local "YYYY-MM-DD" strings, never as timestamps,
// so a transaction stays on the day the user picked whatever their time zone.

export type Period = "day" | "week" | "month" | "year";

const pad = (n: number) => String(n).padStart(2, "0");
export const toKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseKey = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
/** Monday-based week */
export const startOfWeek = (d: Date) => { const s = startOfDay(d); s.setDate(s.getDate() - (s.getDay() + 6) % 7); return s; };
export const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const daysIn = (y: number, m: number) => new Date(y, m + 1, 0).getDate();
export const monthKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** [start, end) of the period containing `a` */
export function periodRange(p: Period, a: Date): [Date, Date] {
  if (p === "day") { const s = startOfDay(a); return [s, addDays(s, 1)]; }
  if (p === "week") { const s = startOfWeek(a); return [s, addDays(s, 7)]; }
  if (p === "month") return [new Date(a.getFullYear(), a.getMonth(), 1), new Date(a.getFullYear(), a.getMonth() + 1, 1)];
  return [new Date(a.getFullYear(), 0, 1), new Date(a.getFullYear() + 1, 0, 1)];
}
export const inRange = (d: Date, [s, t]: [Date, Date]) => d >= s && d < t;

export const niceDate = (k: string) =>
  parseKey(k).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
