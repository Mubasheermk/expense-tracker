// Shared test setup: opens the built app with the in-memory backend (window.__SPENDLY_TEST__)
// and sample data relative to today, so tests never touch the real Firebase project.
import { expect, type Page } from "@playwright/test";

const pad = (n: number) => String(n).padStart(2, "0");
export const key = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return d; };
const m = (off: number, day: number) => { const t = new Date(); return key(new Date(t.getFullYear(), t.getMonth() + off, day)); };

export function seed(): Record<string, Record<string, unknown>> {
  return {
    "users/u1/expenses/e1": { title: "Groceries", amount: 180, date: m(0, 2), category: "Food", payment: "Card" },
    "users/u1/expenses/e2": { title: "Dinner out", amount: 95, date: m(0, 5), category: "Food", payment: "Card" },
    "users/u1/expenses/e3": { title: "Gas", amount: 60, date: m(0, 4), category: "Transport", payment: "Card" },
    "users/u1/expenses/e4": { title: "Shoes", amount: 140, date: m(0, 1), category: "Shopping", payment: "Card" },
    "users/u1/expenses/e5": { title: "Groceries", amount: 120, date: m(-1, 3), category: "Food", payment: "Card" },
    "users/u1/expenses/e6": { title: "Train pass", amount: 95, date: m(-1, 2), category: "Transport", payment: "Card" },
    "users/u1/expenses/e7": { title: "Movie", amount: 30, date: m(-1, 6), category: "Entertainment", payment: "Card", note: "Date night #fun", tags: ["fun"] },
    "users/u1/settings/budgets": { limits: { _total: 900, Food: 300, Transport: 200, Shopping: 120 } },
    // Rent started 3 months ago on the 31st (falls back to shorter months' last day) → should backfill
    "users/u1/recurring/r1": { title: "Rent", amount: 1850, category: "Bills", payment: "Bank Transfer", frequency: "monthly", anchorDay: 31,
      startDate: m(-3, 31), nextDate: m(-3, 31), active: true }
  };
}

export async function openApp(page: Page, opts: { seed?: Record<string, Record<string, unknown>> } = {}) {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.addInitScript(cfg => { (window as unknown as { __SPENDLY_TEST__: unknown }).__SPENDLY_TEST__ = cfg; }, { seed: opts.seed || seed() });
  // Record every toast, since a later toast can replace an earlier one on screen
  await page.addInitScript(() => {
    const w = window as unknown as { __toasts: string[] };
    w.__toasts = [];
    new MutationObserver(() => {
      const t = document.getElementById("toast"); const x = t?.textContent?.trim();
      if (x && w.__toasts[w.__toasts.length - 1] !== x) w.__toasts.push(x);
    }).observe(document, { childList: true, characterData: true, subtree: true });
  });
  await page.route(/fonts\.googleapis\.com|fonts\.gstatic\.com/, r => r.fulfill({ body: "", contentType: "text/css" }));
  await page.goto("/");
  await expect(page.locator("#dbStatus")).toContainText("Synced");
  return errors;
}
export const store = (page: Page) => page.evaluate(() => (window as unknown as { __store: Record<string, Record<string, unknown>> }).__store);
export const noErrors = (errors: string[]) => expect(errors, "JavaScript errors on the page").toEqual([]);
export const sawToast = (page: Page, text: string) =>
  expect.poll(() => page.evaluate(() => (window as unknown as { __toasts: string[] }).__toasts.join("\n")), { timeout: 8000 }).toContain(text);
