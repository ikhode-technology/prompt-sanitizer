import type { ReactNode } from "react";

/** Numbered showcase section: "01  Title  description" + bordered stage. */
export default function Section({ n, title, desc, actions, children, stageClass = "", className = "" }: {
  n: number; title: string; desc?: ReactNode; actions?: ReactNode; children: ReactNode; stageClass?: string; className?: string;
}) {
  return (
    <section className={`sec ${className}`}>
      <div className="sec-head">
        <span className="sec-n">{String(n).padStart(2, "0")}</span>
        <b>{title}</b>
        {desc && <span className="desc">{desc}</span>}
        {actions && <div className="actions">{actions}</div>}
      </div>
      <div className={`stage ${stageClass}`}>{children}</div>
    </section>
  );
}
