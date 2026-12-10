import type { BatchOp, Backend } from "./backend";
import { addDays, daysIn, parseKey, toKey } from "./dates";
import type { Frequency, Recurring } from "./types";

export const FREQ_LABEL: Record<Frequency, string> = { weekly: "Weekly", monthly: "Monthly", yearly: "Yearly" };

/** The next date after `key` for a rule. Monthly/yearly keep the anchor day, falling back to the month's last day. */
export function advanceDate(r: Pick<Recurring, "frequency" | "anchorDay">, key: string): string {
  const d = parseKey(key);
  if (r.frequency === "weekly") return toKey(addDays(d, 7));
  const day = r.anchorDay || d.getDate();
  if (r.frequency === "yearly") { const y = d.getFullYear() + 1, m = d.getMonth(); return toKey(new Date(y, m, Math.min(day, daysIn(y, m)))); }
  let y = d.getFullYear(), m = d.getMonth() + 1; if (m > 11) { m = 0; y++; }
  return toKey(new Date(y, m, Math.min(day, daysIn(y, m))));
}

/**
 * Write every occurrence that's due (on or before today) for each active rule, then move the rule's nextDate on.
 * IDs are deterministic (rec_{ruleId}_{date}), so two devices doing this at once can never create duplicates,
 * and this app and the old site produce the same documents.
 */
export async function processRecurring(backend: Backend, uid: string, rules: Recurring[], today = toKey(new Date())): Promise<number> {
  let created = 0;
  for (const r of rules) {
    if (r.active === false || !r.nextDate || r.nextDate > today) continue;
    const ops: BatchOp[] = [];
    let next = r.nextDate, n = 0;
    while (next <= today && n < 100) {
      ops.push({ kind: "set", path: `users/${uid}/expenses/rec_${r.id}_${next}`, data: {
        title: r.title, amount: r.amount, date: next, category: r.category, payment: r.payment,
        ...(r.note ? { note: r.note } : {}), ...(r.tags && r.tags.length ? { tags: r.tags } : {}),
        ...(r.type === "income" ? { type: "income" } : {}),
        recurringId: r.id, createdAt: backend.serverTime()
      } });
      next = advanceDate(r, next); n++;
    }
    ops.push({ kind: "update", path: `users/${uid}/recurring/${r.id}`, data: { nextDate: next, updatedAt: backend.serverTime() } });
    r.nextDate = next;                       // don't process it again before the snapshot arrives
    backend.batch(ops).catch(err => console.error("Recurring error:", err));
    created += n;
  }
  return created;
}
