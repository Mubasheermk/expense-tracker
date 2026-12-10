// Firebase (modular SDK): Google sign-in, Firestore with an offline cache, and App Check.
import { initializeApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signInWithRedirect, signOut } from "firebase/auth";
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, onSnapshot, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp, deleteField
} from "firebase/firestore";
import type { Backend } from "./backend";

// The web API key is public by design: access is controlled by Firestore rules, App Check
// and the key's website restrictions. Never put service-account credentials in this app.
const firebaseConfig = {
  apiKey: "AIzaSyDwTNP04aAS1HZ2B7JOn_9ullSvd1fqfbk",
  authDomain: "expense-tracker-ff67b.firebaseapp.com",
  projectId: "expense-tracker-ff67b",
  storageBucket: "expense-tracker-ff67b.firebasestorage.app",
  messagingSenderId: "680384452888",
  appId: "1:680384452888:web:de60cec077929ec5dee66d"
};
const RECAPTCHA_ENTERPRISE_KEY = "6LeWlhUuAAAAANbt2XgzcoTnZior0PBCTBOD0qKD";

export function createFirebaseBackend(): Backend {
  const app = initializeApp(firebaseConfig);
  // App Check must start before Firestore or Auth make requests
  initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(RECAPTCHA_ENTERPRISE_KEY), isTokenAutoRefreshEnabled: true });
  const auth = getAuth(app);
  let db;
  try {
    db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  } catch (err) {
    console.warn("Offline cache unavailable:", err);
    db = initializeFirestore(app, {});
  }
  const fs = db;

  return {
    onAuth: cb => onAuthStateChanged(auth, u => cb(u && {
      uid: u.uid, displayName: u.displayName, email: u.email, photoURL: u.photoURL, creationTime: u.metadata.creationTime
    })),
    async signIn() {
      const provider = new GoogleAuthProvider();
      try { await signInWithPopup(auth, provider); }
      catch (err) {
        const code = (err as { code?: string }).code;
        if (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-this-environment") return signInWithRedirect(auth, provider);
        if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") return;
        throw err;
      }
    },
    signOut: () => signOut(auth),
    watchCollection: (path, cb, onError) =>
      onSnapshot(collection(fs, path), snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() } as never))), onError),
    watchDoc: (path, cb, onError) =>
      onSnapshot(doc(fs, path), snap => cb(snap.exists() ? snap.data() as never : null), onError),
    add(collectionPath, data) {
      const ref = doc(collection(fs, collectionPath));
      return { id: ref.id, done: setDoc(ref, data) };
    },
    set: (path, data, merge) => setDoc(doc(fs, path), data, { merge: !!merge }),
    update: (path, data) => updateDoc(doc(fs, path), data),
    remove: path => deleteDoc(doc(fs, path)),
    async batch(ops) {
      const b = writeBatch(fs);
      for (const op of ops) {
        const ref = doc(fs, op.path);
        if (op.kind === "set") b.set(ref, op.data, { merge: !!op.merge });
        else if (op.kind === "update") b.update(ref, op.data);
        else b.delete(ref);
      }
      await b.commit();
    },
    serverTime: () => serverTimestamp(),
    deleteField: () => deleteField(),
    isOnline: () => navigator.onLine
  };
}
