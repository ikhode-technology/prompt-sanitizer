import type { Finding } from "../api/client";
import { useCopy } from "./Copy";
import { ICheck } from "./Icons";
import { kindInfo } from "./kinds";

/** Recommendation card with a confidence meter and actions. */
export default function Recommendation({ total, findings, sanitized, onRestore }: {
  total: number; findings: Finding[]; sanitized: string; onRestore: () => void;
}) {
  const [done, copy] = useCopy();
  const high = total > 0;
  return (
    <div className="rec">
      <h4>{high ? "Safe to paste into an AI chat" : "Nothing sensitive detected"}</h4>
      <p>
        {high ? <>Hidden {findings.map((f, i) => (
          <span key={f.type}>{i > 0 && " "}<span className={`tag ${kindInfo(f.type).tone}`}>{f.count} {kindInfo(f.type).label}</span></span>
        ))}. Paste the sanitized text, then use <b>Restore</b> on the reply to get your real values back.</>
          : <>No known secret patterns were found. Check for company-specific names and add them as <b>Rules</b>.</>}
      </p>
      <div className="rec-foot">
        <span className="conf">
          <span className={`meter ${high ? "high" : "low"}`}><i /><i /><i /></span>
          {high ? "High confidence" : "Review manually"}
        </span>
        <div className="grow" />
        {high && <button className="btn btn-outline" onClick={onRestore}>Restore reply</button>}
        <button className="btn btn-blue" onClick={() => copy(sanitized)}>
          {done ? <><ICheck size={14} />Copied</> : "Copy sanitized"}
        </button>
      </div>
    </div>
  );
}
