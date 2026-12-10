// App state (Zustand). Firestore listeners feed it; components read from it.
import { create } from "zustand";
import { getBackend, type Backend, type Unsub } from "./lib/backend";
import { parseKey } from "./lib/dates";
import { processRecurring } from "./lib/recurring";
import type { AppUser, BudgetsDoc, Category, CategoriesDoc, Recurring, RecurringDoc, Txn, TxnDoc, TxnType } from "./lib/types";

export type SyncStatus = "signed-out" | "loading" | "ready" | "error";
export type DateRange = "" | "this-month" | "last-month" | "last-30" | "this-year" | "last-year" | "custom";

export interface Filters { q: string; cat: string; range: DateRange; from: string; to: string }
export const NO_FILTERS: Filters = { q: "", cat: "", range: "", from: "", to: "" };

interface State {
  backend: Backend | null;
  user: AppUser | null;
  authReady: boolean;
  status: SyncStatus;
  error: string;
  online: boolean;
  records: Txn[];                 // expenses and income, newest first
  budgets: BudgetsDoc;
  recurring: Recurring[];
  customCats: Category[];
  // UI state shared between components
  formType: TxnType;
  editing: Txn | null;
  filters: Filters;
  toast: { msg: string; n: number } | null;

  init(): Promise<void>;
  setFormType(t: TxnType): void;
  startEdit(t: Txn | null): void;
  setFilters(f: Partial<Filters>): void;
  showToast(msg: string): void;
}

let unsubs: Unsub[] = [];
let processing = false;

const byNewest = (a: Txn, b: Txn) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0);

export const useStore = create<State>((set, get) => ({
  backend: null, user: null, authReady: false, status: "signed-out", error: "", online: navigator.onLine,
  records: [], budgets: {}, recurring: [], customCats: [],
  formType: "expense", editing: null, filters: NO_FILTERS, toast: null,

  async init() {
    const backend = await getBackend();
    set({ backend });
    addEventListener("online", () => set({ online: true }));
    addEventListener("offline", () => set({ online: false }));
    backend.onAuth(user => {
      unsubs.forEach(u => u()); unsubs = [];
      set({ user, authReady: true, records: [], budgets: {}, recurring: [], customCats: [], editing: null, filters: NO_FILTERS,
        status: user ? "loading" : "signed-out", error: "" });
      if (!user) return;
      const base = `users/${user.uid}`;
      const fail = (e: Error) => { console.error(e); set({ status: "error", error: e.message }); };
      unsubs.push(backend.watchCollection<TxnDoc>(`${base}/expenses`, docs => {
        const records = docs.map(d => ({ ...d, amount: Number(d.amount) || 0, _date: parseKey(d.date) })).sort(byNewest);
        set({ records, status: "ready" });
      }, fail));
      unsubs.push(backend.watchDoc<BudgetsDoc>(`${base}/settings/budgets`, d => set({ budgets: d || {} }), e => console.error(e)));
      unsubs.push(backend.watchDoc<CategoriesDoc>(`${base}/settings/categories`, d => set({ customCats: (d && d.custom) || [] }), e => console.error(e)));
      unsubs.push(backend.watchCollection<RecurringDoc>(`${base}/recurring`, rules => {
        set({ recurring: rules });
        if (processing) return;
        processing = true;
        processRecurring(backend, user.uid, rules)
          .then(n => { if (n) get().showToast(`🔁 Added ${n} recurring expense${n === 1 ? "" : "s"}`); })
          .finally(() => { processing = false; });
      }, e => console.error(e)));
    });
  },
  setFormType: formType => set({ formType }),
  startEdit: editing => set(editing ? { editing, formType: editing.type === "income" ? "income" : "expense" } : { editing: null }),
  setFilters: f => set({ filters: { ...get().filters, ...f } }),
  showToast: msg => set({ toast: { msg, n: (get().toast?.n || 0) + 1 } })
}));

/** Spending only / income only */
export const isIncome = (t: { type?: string }) => t.type === "income";
