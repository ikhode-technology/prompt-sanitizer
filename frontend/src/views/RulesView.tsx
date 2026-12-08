import { useEffect, useState } from "react";
import { api, type Rule, type RuleKind } from "../api/client";
import CodeBlock from "../components/CodeBlock";
import { ICheck, IEdit, IPlus, ITrash } from "../components/Icons";
import Section from "../components/Section";
import Seg from "../components/Seg";

const KINDS: { id: RuleKind; label: string; tone: string; dot: string; placeholder: string; help: string }[] = [
  { id: "term", label: "Word", tone: "t-violet", dot: "var(--violet)", placeholder: "AcmeCorp", help: "Company, project, customer or user names → [NAME_1]" },
  { id: "domain", label: "Domain", tone: "t-cyan", dot: "var(--cyan)", placeholder: "acme.io", help: "The domain and all its subdomains → [HOST_1]" },
  { id: "regex", label: "Regex", tone: "t-orange", dot: "var(--orange)", placeholder: "TICKET-\\d+", help: "Python regex. If it has a capture group, only group 1 is hidden." },
];
const kindOf = (k: RuleKind) => KINDS.find((x) => x.id === k)!;

export default function RulesView({ notify }: { notify: (m: string, err?: boolean) => void }) {
  const [rules, setRules] = useState<Rule[]>([]);
  const [filter, setFilter] = useState<RuleKind | "all">("all");
  const [kind, setKind] = useState<RuleKind>("term");
  const [value, setValue] = useState("");
  const [label, setLabel] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState({ value: "", label: "" });
  const [test, setTest] = useState("Deploy AcmeCorp api to api.acme.io, see TICKET-482");
  const [testOut, setTestOut] = useState<string | null>(null);

  const load = () => api.listRules().then(setRules).catch((e) => notify(e.message, true));
  useEffect(() => { load(); }, []);

  const wrap = async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); if (ok) notify(ok); load(); } catch (e) { notify((e as Error).message, true); }
  };
  const add = () => value.trim() && wrap(async () => {
    await api.createRule({ kind, value: value.trim(), label: label.trim(), enabled: true });
    setValue(""); setLabel("");
  }, "Rule added");
  const save = (r: Rule) => wrap(async () => {
    await api.updateRule(r.id, { value: draft.value, label: draft.label });
    setEditing(null);
  }, "Rule updated");

  const runTest = async () => {
    try {
      const res = await fetch("/api/sanitize", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: test, template: "raw" }),
      });
      const j = await res.json();
      setTestOut(res.ok ? j.sanitized : String(j.detail));
    } catch (e) { notify((e as Error).message, true); }
  };

  const k = kindOf(kind);
  const visible = filter === "all" ? rules : rules.filter((r) => r.kind === filter);

  return (
    <>
      <Section n={1} title="Add rule" desc="Things only you know are sensitive.">
        <div className="inner">
          <Seg value={kind} onChange={setKind} options={KINDS.map((x) => ({ id: x.id, label: x.label }))} />
          <div className="add-bar">
            <input className="input" placeholder={k.placeholder} value={value} onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && add()} />
            {kind === "regex" && (
              <input className="input label" placeholder="Label, e.g. TICKET" value={label} maxLength={40}
                onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
            )}
            <button className="btn btn-blue" onClick={add} disabled={!value.trim()}><IPlus size={14} />Add</button>
          </div>
          <span className="muted small">{k.help}</span>
        </div>
      </Section>

      <Section n={2} title="Rules" desc="Click a status to turn a rule on or off.">
        <div className="inner">
          <div className="filters">
            <button className={`filter ${filter === "all" ? "on" : ""}`} onClick={() => setFilter("all")}>All <span className="n">{rules.length}</span></button>
            {KINDS.map((x) => (
              <button key={x.id} className={`filter ${filter === x.id ? "on" : ""}`} onClick={() => setFilter(x.id)}>
                <i style={{ background: x.dot }} />{x.label} <span className="n">{rules.filter((r) => r.kind === x.id).length}</span>
              </button>
            ))}
          </div>
          <div className="table-wrap">
            {visible.length === 0 ? (
              <div className="empty-row">No rules yet. Add your company name, internal domains or ticket formats.</div>
            ) : (
              <table>
                <thead><tr><th style={{ width: 34 }} /><th>Value</th><th>Type</th><th>Label</th><th>Status</th><th /></tr></thead>
                <tbody>
                  {visible.map((r, i) => (
                    <tr key={r.id} className={r.enabled ? "" : "off"}>
                      <td className="num">{i + 1}</td>
                      <td className="val">
                        {editing === r.id
                          ? <input className="input" value={draft.value} autoFocus onChange={(e) => setDraft({ ...draft, value: e.target.value })}
                            onKeyDown={(e) => { if (e.key === "Enter") save(r); if (e.key === "Escape") setEditing(null); }} />
                          : r.value}
                      </td>
                      <td><span className={`tag ${kindOf(r.kind).tone}`}>{kindOf(r.kind).label}</span></td>
                      <td>
                        {editing === r.id && r.kind === "regex"
                          ? <input className="input" value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
                          : <span className="muted">{r.label || "—"}</span>}
                      </td>
                      <td className="keep">
                        <button className={`tag status-pill ${r.enabled ? "t-green" : "t-gray"}`}
                          onClick={() => wrap(() => api.updateRule(r.id, { enabled: !r.enabled }))}>
                          {r.enabled ? "Enabled" : "Disabled"}
                        </button>
                      </td>
                      <td className="acts keep">
                        {editing === r.id
                          ? <button className="icon-btn" title="Save" onClick={() => save(r)}><ICheck size={14} /></button>
                          : <button className="icon-btn" title="Edit" onClick={() => { setEditing(r.id); setDraft({ value: r.value, label: r.label }); }}><IEdit size={14} /></button>}
                        <button className="icon-btn danger" title="Delete" onClick={() => wrap(() => api.deleteRule(r.id), "Rule deleted")}><ITrash size={14} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="table-foot">
              <span>{rules.filter((r) => r.enabled).length} enabled</span>
              <span>Stored locally in SQLite</span>
            </div>
          </div>
        </div>
      </Section>

      <Section n={3} title="Test" desc="Try your rules against some text. Nothing is saved.">
        <div className="inner">
          <div className="add-bar">
            <input className="input" value={test} onChange={(e) => setTest(e.target.value)} onKeyDown={(e) => e.key === "Enter" && runTest()} />
            <button className="btn btn-soft" onClick={runTest}>Run</button>
          </div>
          {testOut !== null && <CodeBlock filename="result.txt" text={testOut} />}
        </div>
      </Section>
    </>
  );
}
