import type { Category, TxnType } from "./types";

export const DEFAULT_CATEGORIES: Category[] = [
  { name: "Food", icon: "🍔", color: "#ff6b6b" },
  { name: "Transport", icon: "🚗", color: "#2e86de" },
  { name: "Shopping", icon: "🛍️", color: "#ff4d8d" },
  { name: "Bills", icon: "💡", color: "#feca57" },
  { name: "Entertainment", icon: "🎬", color: "#8854d0" },
  { name: "Health", icon: "💊", color: "#1dd1a1" },
  { name: "Travel", icon: "✈️", color: "#00c9a7" },
  { name: "Education", icon: "📚", color: "#ff9f43" },
  { name: "Other", icon: "📦", color: "#778ca3" }
];
export const INCOME_CATEGORIES: Category[] = [
  { name: "Salary", icon: "💼", color: "#10ac84" },
  { name: "Freelance", icon: "🧑‍💻", color: "#00b894" },
  { name: "Investments", icon: "📈", color: "#0984e3" },
  { name: "Gifts", icon: "🎁", color: "#e84393" },
  { name: "Refunds", icon: "↩️", color: "#00cec9" },
  { name: "Other income", icon: "💵", color: "#6ab04c" }
];
export const PAY_OPTIONS: Record<TxnType, string[]> = {
  expense: ["Card", "Cash", "Bank Transfer", "Mobile Pay", "Other"],
  income: ["Direct Deposit", "Bank Transfer", "Cash", "Check", "Mobile Pay", "Other"]
};

/** Defaults, then the user's own categories, with "Other" always last */
export function expenseCategories(custom: Category[]): Category[] {
  const names = new Set(DEFAULT_CATEGORIES.map(c => c.name));
  const mine = custom.filter(c => c && c.name && !names.has(c.name));
  return [...DEFAULT_CATEGORIES.slice(0, -1), ...mine, DEFAULT_CATEGORIES[DEFAULT_CATEGORIES.length - 1]];
}
export function categoryMap(custom: Category[]): Record<string, Category> {
  return Object.fromEntries([...expenseCategories(custom), ...INCOME_CATEGORIES].map(c => [c.name, c]));
}
export const OTHER = DEFAULT_CATEGORIES[DEFAULT_CATEGORIES.length - 1];
