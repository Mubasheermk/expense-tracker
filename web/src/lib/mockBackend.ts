// In-memory stand-in for Firebase, used only by the automated tests (window.__SPENDLY_TEST__).
// Mirrors the old site's tests/mock-firebase.js: window.__store (path → document) and
// window.__emit() let tests inspect and change data. It never talks to the real project.
import type { Backend, Data } from "./backend";
import type { AppUser } from "./types";

const DEL = { __del: 1 }, TS = { __ts: 1 };
const resolve = (v: unknown) => v === TS ? new Date().toISOString() : v;
function merge(a: Data, b: Data): Data {
  const r: Data = { ...a };
  for (const [k, v] of Object.entries(b)) {
    if (v === DEL) delete r[k];
    else if (v && typeof v === "object" && "__inc" in (v as Data)) r[k] = ((r[k] as number) || 0) + ((v as Data).__inc as number);
    else r[k] = resolve(v);
  }
  return r;
}

declare global { interface Window { __store?: Record<string, Data>; __emit?: () => void } }

export function createMockBackend(cfg: { seed?: Record<string, Data>; user?: Partial<AppUser> }): Backend {
  const store: Record<string, Data> = { ...(cfg.seed || {}) };
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach(l => setTimeout(l, 0));
  window.__store = store; window.__emit = emit;
  let auto = 0;
  const user: AppUser = { uid: "u1", displayName: "Test User", email: null, photoURL: null, ...cfg.user };
  let authCb: ((u: AppUser | null) => void) | null = null;
  const isChild = (k: string, path: string) => k.startsWith(path + "/") && k.split("/").length === path.split("/").length + 1;
  const write = (path: string, data: Data, mergeIt = false) => { store[path] = merge(mergeIt ? store[path] || {} : {}, data); };

  return {
    onAuth(cb) { authCb = cb; setTimeout(() => cb(user), 10); return () => { authCb = null; }; },
    async signIn() { authCb?.(user); },
    async signOut() { authCb?.(null); },
    watchCollection(path, cb) {
      const fire = () => cb(Object.keys(store).filter(k => isChild(k, path)).map(k => ({ id: k.split("/").pop()!, ...store[k] } as never)));
      listeners.add(fire); fire();
      return () => { listeners.delete(fire); };
    },
    watchDoc(path, cb) {
      const fire = () => cb(path in store ? store[path] as never : null);
      listeners.add(fire); fire();
      return () => { listeners.delete(fire); };
    },
    add(collectionPath, data) { const id = "auto" + (++auto); write(collectionPath + "/" + id, data); emit(); return { id, done: Promise.resolve() }; },
    async set(path, data, mergeIt) { write(path, data, mergeIt); emit(); },
    async update(path, data) {
      if (!(path in store)) throw new Error("No document to update: " + path);
      write(path, data, true); emit();
    },
    async remove(path) { delete store[path]; emit(); },
    async batch(ops) {
      for (const op of ops) {
        if (op.kind === "set") write(op.path, op.data, op.merge);
        else if (op.kind === "update") write(op.path, op.data, true);
        else delete store[op.path];
      }
      emit();
    },
    serverTime: () => TS,
    deleteField: () => DEL,
    isOnline: () => true
  };
}
