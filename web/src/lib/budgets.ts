import { monthKey, periodRange, inRange } from "./dates";
import type { BudgetsDoc, Txn } from "./types";

/** Spending per category (and in total) for the calendar month containing `when` */
export function monthSpend(expenses: Txn[], when = new Date()) {
  const r = periodRange("month", when); const by: Record<string, number> = {}; let total = 0;
  for (const e of expenses) if (inRange(e._date, r)) { by[e.category] = (by[e.category] || 0) + e.amount; total += e.amount; }
  return { by, total };
}

/**
 * Rollover: what's left (or overspent) in earlier months carries into this one. Counts every month
 * since rollover was switched on for that budget, up to 12 months back, using today's limit.
 */
export function carryOver(b: BudgetsDoc, expenses: Txn[], key: string, when = new Date()): number {
  const since = b.rollover?.[key], limit = b.limits?.[key];
  if (!since || !limit || !(limit > 0)) return 0;
  let carry = 0;
  for (let i = 12; i >= 1; i--) {
    const m = new Date(when.getFullYear(), when.getMonth() - i, 1);
    if (monthKey(m) < since) continue;
    const { by, total } = monthSpend(expenses, m);
    carry += limit - (key === "_total" ? total : (by[key] || 0));
  }
  return Math.round(carry * 100) / 100;
}
export const effectiveLimit = (b: BudgetsDoc, expenses: Txn[], key: string) => {
  const l = b.limits?.[key]; return l && l > 0 ? l + carryOver(b, expenses, key) : 0;
};

/** Warning after adding an expense: over budget, or at 80% or more */
export function budgetWarning(b: BudgetsDoc, expenses: Txn[], category: string): string | null {
  const { by, total } = monthSpend(expenses);
  const check = (label: string, spent: number, key: string) => {
    if (!(b.limits?.[key]! > 0)) return null;
    const limit = effectiveLimit(b, expenses, key), p = limit > 0 ? spent / limit * 100 : 100;
    if (p >= 100) return `🚨 ${label} is over budget (${limit > 0 ? Math.round(p) + "%" : "nothing left"})`;
    if (p >= 80) return `⚠️ ${label} is at ${Math.round(p)}% of budget`;
    return null;
  };
  return check(category, by[category] || 0, category) || check("Total", total, "_total");
}
