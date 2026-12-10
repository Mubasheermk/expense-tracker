// The app talks to its data through this small interface instead of calling Firebase directly.
// In the browser it's backed by Firebase (firebaseBackend.ts). The tests swap in an in-memory
// copy (mockBackend.ts) by setting window.__SPENDLY_TEST__ before the app loads, so they never
// touch real data. Paths are full Firestore paths, e.g. "users/abc/expenses".

import type { AppUser } from "./types";

export type Unsub = () => void;
export type Data = Record<string, unknown>;
export type WithId<T> = T & { id: string };
export type BatchOp =
  | { kind: "set"; path: string; data: Data; merge?: boolean }
  | { kind: "update"; path: string; data: Data }
  | { kind: "delete"; path: string };

export interface Backend {
  onAuth(cb: (user: AppUser | null) => void): Unsub;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
  /** Live list of a collection's documents (newest data first is up to the caller) */
  watchCollection<T>(path: string, cb: (docs: WithId<T>[]) => void, onError?: (e: Error) => void): Unsub;
  watchDoc<T>(path: string, cb: (doc: T | null) => void, onError?: (e: Error) => void): Unsub;
  /** Writes apply locally right away and sync later, so callers usually don't await them */
  add(collectionPath: string, data: Data): { id: string; done: Promise<void> };
  set(path: string, data: Data, merge?: boolean): Promise<void>;
  update(path: string, data: Data): Promise<void>;
  remove(path: string): Promise<void>;
  /** Up to 400 operations per call */
  batch(ops: BatchOp[]): Promise<void>;
  serverTime(): unknown;
  deleteField(): unknown;
  isOnline(): boolean;
}

declare global {
  interface Window { __SPENDLY_TEST__?: { seed?: Record<string, Data>; user?: Partial<AppUser> } }
}

let current: Promise<Backend> | null = null;
/** The backend for this page: the in-memory mock in tests, otherwise Firebase (loaded on demand) */
export function getBackend(): Promise<Backend> {
  return current ||= window.__SPENDLY_TEST__
    ? import("./mockBackend").then(m => m.createMockBackend(window.__SPENDLY_TEST__!))
    : import("./firebaseBackend").then(m => m.createFirebaseBackend());
}
