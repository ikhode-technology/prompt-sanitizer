import { useEffect } from "react";
import { ICheck } from "../components/Icons";
import { kindInfo } from "../components/kinds";
import Section from "../components/Section";
import { EXAMPLES } from "../lib/samples";

export type SettingsFocus = "hidden" | "privacy" | undefined;

/** Reference info moved off the home screen: what gets hidden + privacy guarantees. */
export default function SettingsView({ focus }: { focus?: SettingsFocus }) {
  useEffect(() => {
    if (focus) document.getElementById(`settings-${focus}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focus]);

  return (
    <>
      <div id="settings-hidden">
        <Section n={1} title="What gets hidden" desc="Pattern-based detection that runs fully offline.">
          <div className="inner">
            <div className="table-wrap">
              <table>
                <thead><tr><th style={{ width: 34 }} /><th>You paste</th><th>AI sees</th><th>Type</th></tr></thead>
                <tbody>
                  {EXAMPLES.map((e, i) => {
                    const k = e.type === "KEPT" ? { tone: "t-gray", label: "Not secret" } : kindInfo(e.type);
                    return (
                      <tr key={i}>
                        <td className="num">{i + 1}</td>
                        <td className="val">{e.input}</td>
                        <td className="val">{e.type === "KEPT" ? <span className="muted">{e.output}</span> : <span className="ph">{e.output}</span>}</td>
                        <td><span className={`tag ${k.tone}`}>{k.label}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="table-foot"><span>{EXAMPLES.length} examples</span><span>+ tokens for GitHub, GitLab, Slack, Stripe, OpenAI, Vault…</span></div>
            </div>
          </div>
        </Section>
      </div>

      <div id="settings-privacy">
        <Section n={2} title="Privacy" desc="What is and isn't kept.">
          <div className="tasks">
            {[
              ["Raw input stays in this tab", "never stored"],
              ["Real values ↔ placeholders", "memory only"],
              ["Sanitized prompts + rules", "SQLite volume"],
              ["Bound to 127.0.0.1", "no outbound calls"],
            ].map(([a, b]) => (
              <div className="task" key={a}><span className="tick"><ICheck size={14} /></span><b>{a}</b><span className="meta">{b}</span></div>
            ))}
          </div>
        </Section>
      </div>
    </>
  );
}
