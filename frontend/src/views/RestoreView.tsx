import { useState } from "react";
import { api, type MappingItem } from "../api/client";
import CodeBlock from "../components/CodeBlock";
import { IChat, ILines, IRestore } from "../components/Icons";
import { kindInfo, typeOfPlaceholder } from "../components/kinds";
import Section from "../components/Section";

export default function RestoreView({ mapping, title, notify }: {
  mapping: MappingItem[]; title?: string; notify: (m: string, err?: boolean) => void;
}) {
  const [input, setInput] = useState("");
  const [out, setOut] = useState<{ text: string; replaced: number } | null>(null);
  const types = [...new Set(mapping.map((m) => (m.kind ?? typeOfPlaceholder(m.placeholder, m.original))))];

  const run = async () => {
    try { setOut(await api.restore(input, mapping)); } catch (e) { notify((e as Error).message, true); }
  };

  return (
    <>
      <Section n={1} title="Mapping" desc="Placeholders from the current chat, kept in memory only.">
        <div className="inner">
          <div className="ctx">
            <div className="ctx-head"><IChat size={14} />{title ?? "No chat selected"}<span className="meta">{mapping.length} values</span></div>
            <div className="ctx-body">
              {mapping.length === 0
                ? "No mapping in memory. Sanitize something in a chat (in this tab), then come back here."
                : <div className="row wrap">{types.map((t) => <span key={t} className={`tag ${kindInfo(t).tone}`}>{kindInfo(t).label}</span>)}</div>}
            </div>
          </div>
        </div>
      </Section>

      <Section n={2} title="Paste AI answer" desc="Placeholders like [SECRET_1] become your real values again.">
        <div className="inner">
          <textarea className="input textarea" rows={9} value={input} placeholder="Paste the AI's reply here…"
            onChange={(e) => setInput(e.target.value)} />
          <div className="row">
            <span className="muted small"><ILines size={12} /> {input.length.toLocaleString()} chars</span>
            <div className="grow" />
            <button className="btn btn-blue" disabled={!input.trim() || !mapping.length} onClick={run}>
              <IRestore size={14} />Restore values
            </button>
          </div>
        </div>
      </Section>

      {out && (
        <Section n={3} title="Restored" desc={`${out.replaced} placeholder${out.replaced === 1 ? "" : "s"} replaced. Contains real secrets, so don't paste it into an AI.`}>
          <div className="inner">
            <CodeBlock filename="answer.restored.md" text={out.text} highlight={false}
              headRight={<span className="tag t-red" style={{ marginRight: 4 }}><i />real values</span>} />
          </div>
        </Section>
      )}
    </>
  );
}
