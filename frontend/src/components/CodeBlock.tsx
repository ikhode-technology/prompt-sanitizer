import { Fragment, useMemo, type ReactNode } from "react";
import type { DiffLine } from "../lib/diff";
import CopyBtn from "./Copy";
import { ICode } from "./Icons";

// Fallback when no mapping is in memory: [TOKEN_1], masked IPs, and words with an "xx" core.
const FALLBACK = /(\[[A-Z0-9_]+_\d+\]|\b\d{1,3}\.x+\.x+\.\d{1,3}\b|(?<![\w.-])[\w.-]*[a-z0-9]x{2,}[\w-]*(?:\.[\w-]+)*)/g;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function buildPattern(marks?: string[]): RegExp {
  if (!marks?.length) return FALLBACK;
  const alt = [...marks].sort((a, b) => b.length - a.length).map(esc).join("|");
  return new RegExp(`(\\[[A-Z0-9_]+_\\d+\\]|${alt})`, "g");
}

function renderLine(line: string, highlight: boolean, pat: RegExp): ReactNode {
  if (!highlight) return line;
  if (/^#{2,3} /.test(line)) return <span className="h">{line}</span>;
  return line.split(pat).map((part, j) =>
    j % 2 === 1 ? <span key={j} className="ph">{part}</span> : <Fragment key={j}>{part}</Fragment>);
}

/** Line-numbered code block with filename header + copy, optionally showing a diff. */
export default function CodeBlock({ filename, text, diff, highlight = true, headRight, blurDeleted, marks }: {
  filename: string; text: string; diff?: DiffLine[]; highlight?: boolean; headRight?: ReactNode; blurDeleted?: boolean;
  marks?: string[];
}) {
  const pat = useMemo(() => buildPattern(marks), [marks]);
  const lines: DiffLine[] = diff ?? text.split("\n").map((t) => ({ kind: "ctx", text: t }));
  return (
    <div className="codeblock">
      <div className="code-head">
        <span className="fname"><ICode size={14} />{filename}</span>
        <div className="grow" />
        {headRight}
        <CopyBtn text={text} />
      </div>
      <div className="code-body">
        <pre>
          {lines.map((l, i) => (
            <div key={i} className={`cl ${diff ? l.kind : ""}`}>
              <span className="ln">{i + 1}</span>
              <span className={`lc ${l.kind === "del" && blurDeleted ? "blur" : ""}`}>
                {renderLine(l.text, highlight && l.kind !== "del", pat)}{l.text === "" ? " " : null}
              </span>
            </div>
          ))}
        </pre>
      </div>
    </div>
  );
}
