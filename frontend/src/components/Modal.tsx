import { useEffect, type ReactNode } from "react";
import { IX } from "./Icons";

export default function Modal({ title, onClose, children, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? "wide" : ""}`} role="dialog" aria-modal="true">
        <div className="modal-head"><b>{title}</b><button className="icon-btn" onClick={onClose} title="Close"><IX size={15} /></button></div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}
