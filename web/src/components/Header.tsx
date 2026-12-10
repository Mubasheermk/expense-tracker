import { useEffect, useState } from "react";
import { plural } from "../lib/format";
import { useStore } from "../store";

type Theme = "light" | "dark";
const currentTheme = (): Theme => document.documentElement.dataset.theme === "dark" ? "dark" : "light";

/** Apply a theme to the page (the early script in index.html sets it before first paint) */
export function applyTheme(t: Theme, save: boolean) {
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t === "dark" ? "#1d0838" : "#6a11cb");
  if (save) { try { localStorage.setItem("spendly-theme", t); } catch { /* storage blocked */ } }
  window.dispatchEvent(new Event("spendly-theme"));
}
/** Re-render when the theme changes (charts need new colors) */
export function useTheme(): Theme {
  const [t, setT] = useState<Theme>(currentTheme);
  useEffect(() => {
    const on = () => setT(currentTheme());
    window.addEventListener("spendly-theme", on);
    // Follow the system setting until the user picks a theme themselves
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const sys = (e: MediaQueryListEvent) => { let saved = null; try { saved = localStorage.getItem("spendly-theme"); } catch { /* */ } if (!saved) applyTheme(e.matches ? "dark" : "light", false); };
    mq.addEventListener("change", sys);
    return () => { window.removeEventListener("spendly-theme", on); mq.removeEventListener("change", sys); };
  }, []);
  return t;
}

export function Header() {
  const user = useStore(s => s.user), status = useStore(s => s.status), online = useStore(s => s.online);
  const count = useStore(s => s.records.length), backend = useStore(s => s.backend);
  const theme = useTheme();
  const [dot, text] = !online ? ["off", "Offline · changes will sync"]
    : status === "error" ? ["err", "Firebase error — check Firestore rules"]
    : status === "ready" ? ["ok", `Synced · ${plural(count, "record")}`]
    : ["", "Connecting to Firebase…"];
  return (
    <header>
      <h1>💸 <span>Spendly</span> Expense Tracker</h1>
      <div className="hdr-right">
        <button className="theme-btn" id="themeBtn" type="button" onClick={() => applyTheme(theme === "dark" ? "light" : "dark", true)}
          title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"} aria-label="Toggle dark mode">{theme === "dark" ? "☀️" : "🌙"}</button>
        <div className="status"><span className={`dot ${dot}`} id="dbDot"></span><span id="dbStatus">{text}</span></div>
        <div className="user">
          {user?.photoURL && <img id="userPhoto" alt="" referrerPolicy="no-referrer" src={user.photoURL} />}
          <span id="userName">{user?.displayName ? user.displayName.split(" ")[0] : user?.email || ""}</span>
        </div>
        <button className="logout" id="signOutBtn" title="Log out" onClick={() => backend?.signOut()}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>
          Logout
        </button>
      </div>
    </header>
  );
}
