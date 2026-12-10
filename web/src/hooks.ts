import { useMemo } from "react";
import { categoryMap, expenseCategories, INCOME_CATEGORIES, OTHER } from "./lib/categories";
import type { Category, Txn } from "./lib/types";
import { isIncome, useStore } from "./store";

/** Expense categories (defaults + custom), income categories and a name → category lookup */
export function useCategories() {
  const custom = useStore(s => s.customCats);
  return useMemo(() => {
    const map = categoryMap(custom);
    return {
      expense: expenseCategories(custom),
      income: INCOME_CATEGORIES,
      map,
      get: (name: string): Category => map[name] || OTHER
    };
  }, [custom]);
}

/** All records split into spending and income */
export function useSplit(): { records: Txn[]; expenses: Txn[]; incomes: Txn[] } {
  const records = useStore(s => s.records);
  return useMemo(() => ({ records, expenses: records.filter(r => !isIncome(r)), incomes: records.filter(isIncome) }), [records]);
}
