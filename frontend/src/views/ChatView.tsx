import { useEffect, useMemo, useRef, useState } from "react";
import type { MappingItem, Message } from "../api/client";
import CodeBlock from "../components/CodeBlock";
import { IArrowRight, ILines, ILock, ITrash } from "../components/Icons";
import Logo from "../components/Logo";
import Loader from "../components/Loader";
import Recommendation from "../components/Recommendation";
import Section from "../components/Section";
import Seg from "../components/Seg";
import { ReplacementChips, ScrubTrace } from "../components/Trace";
import { lineDiff } from "../lib/diff";
import { SAMPLES } from "../lib/samples";
import type { SettingsFocus } from "./SettingsView";

type Tab = "prompt" | "sanitized" | "diff";

function Turn({ n, msg, raw, mapping, ms, onDelete, onRestore, animate }: {
  animate?: boolean; n: number; msg: Message; raw?: string; mapping?: MappingItem[]; ms?: number; onDelete: () => void; onRestore: () => void;
}) {
  const [tab, setTab] = useState<Tab>("sanitized");
  const [expanded, setExpanded] = useState(false);
  const diff = useMemo(() => (tab === "diff" && raw !== undefined ? lineDiff(raw, msg.sanitized) : undefined), [tab, raw, msg.sanitized]);
  const rawLines = raw?.split("\n") ?? [];
  const tabs: { id: Tab; label: string }[] = [{ id: "sanitized", label: "Sanitized" }, { id: "prompt", label: "Prompt" }];
  if (raw !== undefined) tabs.push({ id: "diff", label: "Diff" });

  return (
    <Section n={n} className={animate ? "reveal" : ""} title={msg.template === "raw" ? "Sanitized text" : `${msg.template[0].toUpperCase()}${msg.template.slice(1)} prompt`}
      desc={msg.total ? `${msg.total} value${msg.total > 1 ? "s" : ""} hidden before it leaves your machine.` : "Nothing sensitive detected."}
      actions={<button className="icon-btn danger" title="Delete" onClick={onDelete}><ITrash size={14} /></button>}>
      <div className="turn-inner">
        {raw !== undefined ? (
          <div className="bubble">
            <pre>{expanded ? raw : rawLines.slice(0, 6).join("\n")}</pre>
            {rawLines.length > 6 && (
              <button className="more" onClick={() => setExpanded(!expanded)}>
                {expanded ? "Show less" : `Show all ${rawLines.length} lines`}
              </button>
            )}
          </div>
        ) : (
          <span className="bubble-note">Original input isn't stored. Only the safe version is kept.</span>
        )}

        <ScrubTrace ms={ms} lines={raw !== undefined ? rawLines.length : msg.sanitized.split("\n").length} findings={msg.findings} />
        <ReplacementChips mapping={mapping} sanitized={msg.sanitized} />

        <div>
          <CodeBlock
            filename={tab === "prompt" ? "prompt.md" : tab === "sanitized" ? "sanitized.txt" : "changes.diff"}
            text={tab === "prompt" ? msg.prompt : msg.sanitized}
            diff={diff}
            marks={mapping?.map((m) => m.placeholder)}
            blurDeleted
          />
          <div style={{ display: "flex", justifyContent: "center" }}>
            <Seg className="seg-center" value={tab} onChange={setTab} options={tabs} />
          </div>
        </div>

        <Recommendation total={msg.total} findings={msg.findings} sanitized={msg.sanitized} onRestore={onRestore} />
      </div>
    </Section>
  );
}

export default function ChatView({ messages, raw, mapping, timings, busy, loading, onSample, onDelete, onRestore, onSettings }: {
  messages: Message[]; raw: Record<number, string>; mapping?: MappingItem[]; timings: Record<number, number>;
  busy: boolean; loading: boolean; onSample: (t: string) => void; onDelete: (m: Message) => void; onRestore: () => void;
  onSettings: (f: SettingsFocus) => void;
}) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [messages.length, busy]);

  if (loading) return <Section n={1} title="Loading" stageClass="stage-center"><Loader label="Loading chat" /></Section>;

  if (!messages.length && !busy) {
    return (
      <div className="home">
        <Logo size={44} />
        <h2 className="home-title">What do you need to sanitize?</h2>
        <p className="home-sub">Paste logs, configs or commands below. Secrets and infra details are hidden before you send them to AI.</p>
        <div className="pills">
          {SAMPLES.map((s) => (
            <button key={s.label} className="pill" onClick={() => onSample(s.text)} title={s.file}>
              <ILines size={14} />{s.label}
            </button>
          ))}
        </div>
        <div className="home-links">
          <button className="link-btn" onClick={() => onSettings("hidden")}>What gets hidden<IArrowRight size={13} /></button>
          <button className="link-btn" onClick={() => onSettings("privacy")}><ILock size={13} />Privacy<IArrowRight size={13} /></button>
        </div>
      </div>
    );
  }

  return (
    <>
      {messages.map((m, i) => (
        <Turn key={m.id} n={i + 1} msg={m} raw={raw[m.id]} mapping={mapping} ms={timings[m.id]}
          onDelete={() => onDelete(m)} onRestore={onRestore} animate={raw[m.id] !== undefined} />
      ))}
      {busy && (
        <Section n={messages.length + 1} title="Working" desc="Scanning for secrets and infrastructure details." stageClass="stage-center">
          <Loader />
        </Section>
      )}
      <div ref={end} />
    </>
  );
}
