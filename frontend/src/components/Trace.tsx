import { useState } from "react";
import type { Finding, MappingItem } from "../api/client";
import { IChevDown, IChevRight, ICheck, IEye, ISpark } from "./Icons";
import { kindInfo, typeOfPlaceholder } from "./kinds";

/** "Thinking"-style expandable trace of what the scrubber did. */
export function ScrubTrace({ ms, lines, findings }: { ms?: number; lines: number; findings: Finding[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="think">
      <button className={`think-head ${open ? "open" : ""}`} onClick={() => setOpen(!open)}>
        <ISpark size={14} className="spark" />
        Scrubbed{ms !== undefined ? ` in ${ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`}` : ""}
        <IChevRight size={13} className="chev" />
      </button>
      {open && (
        <div className="steps">
          <div className="step"><ICheck size={14} />Scanned {lines} line{lines === 1 ? "" : "s"} locally</div>
          {findings.map((f) => (
            <div key={f.type} className="step"><ICheck size={14} />Hid {f.count} × {kindInfo(f.type).label}</div>
          ))}
          <div className="step"><ICheck size={14} />Kept placeholders stable for this chat</div>
        </div>
      )}
    </div>
  );
}

/** Tool-chip list: icon + bold type + mono box (placeholder ← original). */
export function ReplacementChips({ mapping, sanitized }: { mapping?: MappingItem[]; sanitized: string }) {
  const [open, setOpen] = useState(true);
  const [reveal, setReveal] = useState(false);
  const used = (mapping ?? []).filter((m) => sanitized.includes(m.placeholder));
  if (!mapping) return <p className="muted small" style={{ margin: 0 }}>Placeholder mapping isn't stored, so it's gone after a reload.</p>;
  if (!used.length) return null;
  const shown = open ? used.slice(0, 50) : [];
  const types = new Set(used.map((u) => (u.kind ?? typeOfPlaceholder(u.placeholder, u.original))));
  return (
    <div className="chips">
      <div className="row">
        <button className={`chips-head ${open ? "open" : ""}`} onClick={() => setOpen(!open)}>
          <IChevDown size={13} className="chev" />{used.length} replacement{used.length > 1 ? "s" : ""}, {types.size} type{types.size > 1 ? "s" : ""}
        </button>
        <div className="grow" />
        {open && <button className="copy" onClick={() => setReveal(!reveal)}><IEye size={14} />{reveal ? "Hide" : "Reveal"}</button>}
      </div>
      {shown.map((m) => {
        const k = kindInfo((m.kind ?? typeOfPlaceholder(m.placeholder, m.original)));
        return (
          <div className="chip-row" key={m.placeholder}>
            {k.icon}
            <b>{k.label}</b>
            <span className="chip-box">
              <span className="ph">{m.placeholder}</span>
              <span className="arrow">←</span>
              <span className={`orig ${reveal ? "" : "blur"}`}>{m.original.length > 80 ? m.original.slice(0, 80) + "…" : m.original}</span>
            </span>
          </div>
        );
      })}
      {open && used.length > 50 && <span className="muted small">+{used.length - 50} more</span>}
    </div>
  );
}
