// Shapes of the documents stored in Firestore. Both the old site and this app read and
// write exactly these fields, so they can share one database.

export type TxnType = "expense" | "income";

/** users/{uid}/expenses/{id}. A missing `type` means expense. */
export interface TxnDoc {
  title: string;
  amount: number;
  date: string;               // YYYY-MM-DD
  category: string;
  payment: string;
  type?: "income";
  note?: string;
  tags?: string[];
  recurringId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}
/** A transaction as the app uses it: the document plus its ID and parsed date. */
export interface Txn extends TxnDoc { id: string; _date: Date }

export type Frequency = "weekly" | "monthly" | "yearly";

/** users/{uid}/recurring/{id} */
export interface RecurringDoc {
  title: string;
  amount: number;
  category: string;
  payment: string;
  type?: "income";
  note?: string;
  tags?: string[];
  frequency: Frequency;
  anchorDay: number;
  startDate: string;
  nextDate: string;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}
export interface Recurring extends RecurringDoc { id: string }

/** users/{uid}/settings/budgets */
export interface BudgetsDoc {
  limits?: Record<string, number>;           // "_total" plus category names
  rollover?: Record<string, string>;         // key → "YYYY-MM" it started rolling over
  updatedAt?: unknown;
}

export interface Category { name: string; icon: string; color: string }

/** users/{uid}/settings/categories */
export interface CategoriesDoc { custom?: Category[]; updatedAt?: unknown }

export interface AppUser {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
  creationTime?: string;
}
