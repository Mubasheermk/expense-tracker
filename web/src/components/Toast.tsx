import { useEffect, useState } from "react";
import { useStore } from "../store";

export function Toast() {
  const toast = useStore(s => s.toast);
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!toast) return;
    setShow(true);
    const h = setTimeout(() => setShow(false), 2200);
    return () => clearTimeout(h);
  }, [toast]);
  return <div className={`toast ${show ? "show" : ""}`} id="toast" role="status" aria-live="polite">{toast?.msg}</div>;
}
