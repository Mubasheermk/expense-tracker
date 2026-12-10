import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * A dialog rendered at the end of <body>, so cards with blur or transforms can't trap it.
 * Clicking the backdrop or pressing Escape closes it.
 */
export function Modal({ id, onClose, children }: { id: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div className="modal" id={id} role="dialog" aria-modal="true" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>{children}</div>,
    document.body
  );
}
