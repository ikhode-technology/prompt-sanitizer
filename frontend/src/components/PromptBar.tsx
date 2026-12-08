import { useEffect, useRef, useState } from "react";
import type { Options, Template, TemplateInfo } from "../api/client";
import { ICheck, IChevDown, IArrowUp, IPlus, ISliders } from "./Icons";
import Seg from "./Seg";

const TOGGLES: { key: keyof Options; label: string }[] = [
  { key: "ips", label: "IP addresses" },
  { key: "hosts", label: "Hosts & URLs" },
  { key: "projects", label: "Repos, K8s & cloud" },
  { key: "emails", label: "Emails" },
  { key: "macs", label: "MAC addr" },
  { key: "entropy", label: "Random keys" },
  { key: "keep_loopback", label: "Keep 127.x" },
  { key: "use_saved_rules", label: "My rules" },
];

const TEMPLATE_NOTE: Record<string, string> = {
  troubleshoot: "Default", explain: "Teach", review: "Harden", generate: "Build", raw: "No wrapper",
};

export default function PromptBar({ value, onChange, onSend, busy, template, setTemplate, templates, options, setOptions, resetOptions, samples, onSample }: {
  value: string; onChange: (v: string) => void; onSend: () => void; busy: boolean;
  template: Template; setTemplate: (t: Template) => void; templates: TemplateInfo[];
  options: Options; setOptions: (o: Options) => void; resetOptions: () => void;
  samples: { label: string; text: string }[]; onSample: (t: string) => void;
}) {
  const [menu, setMenu] = useState<"tpl" | "opts" | "plus" | null>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 280) + "px";
  }, [value]);

  useEffect(() => {
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setMenu(null); };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(null);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); ta.current?.focus(); }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", key); };
  }, []);

  const current = templates.find((t) => t.id === template);
  const on = TOGGLES.filter((t) => options[t.key]).length;
  const toggle = (m: typeof menu) => setMenu(menu === m ? null : m);

  return (
    <div className="composer-dock">
      <div className="prompt-bar" ref={box}>
        <button className={`pb-btn ${menu === "plus" ? "on" : ""}`} title="Insert sample" onClick={() => toggle("plus")}><IPlus size={16} /></button>
        {menu === "plus" && (
          <div className="pop pop-left" style={{ width: 280 }}>
            <div className="menu-label">Insert a sample</div>
            {samples.map((s) => (
              <button key={s.label} className="menu-item" onClick={() => { onSample(s.text); setMenu(null); ta.current?.focus(); }}>
                <b>{s.label}</b>
              </button>
            ))}
          </div>
        )}

        <textarea
          ref={ta}
          rows={1}
          className={value ? "has-text" : ""}
          value={value}
          placeholder="Paste logs, configs or a question…"
          spellCheck={false}
          autoFocus
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (!busy && value.trim()) onSend();
            }
          }}
        />

        <button className={`pb-btn ${menu === "tpl" ? "on" : ""}`} onClick={() => toggle("tpl")}>
          {current?.label ?? template}<IChevDown size={13} />
        </button>
        {menu === "tpl" && (
          <div className="pop pop-right" style={{ width: 250, right: 74 }}>
            {templates.map((t) => (
              <button key={t.id} className="menu-item" onClick={() => { setTemplate(t.id); setMenu(null); }}>
                <b>{t.label}</b>
                <span className="side-note">{TEMPLATE_NOTE[t.id] ?? ""}</span>
                <span className="tick">{t.id === template && <ICheck size={14} />}</span>
              </button>
            ))}
          </div>
        )}

        <button className={`pb-btn ${menu === "opts" ? "on" : ""}`} title="Detection settings" onClick={() => toggle("opts")}>
          <ISliders size={15} />
        </button>
        {menu === "opts" && (
          <div className="pop pop-right inspector" style={{ right: 38 }}>
            <div className="insp-head">
              Detection
              <button className="link-btn" onClick={resetOptions}>Reset</button>
            </div>
            <div className="insp-body">
              <h5>Mask style</h5>
              <Seg className="seg-block" value={options.mask_style}
                onChange={(v) => setOptions({ ...options, mask_style: v, ip_mode: v })}
                options={[{ id: "partial", label: <span className="mono">do-sxxx-xx-01</span> }, { id: "token", label: <span className="mono">[CLUSTER_1]</span> }]} />
              <p className="insp-note">{options.mask_style === "partial"
                ? "Partial keeps the start and end so you recognise it: registry.acmxxxxxdhq.com, 198.xx.xxx.24."
                : "Token replaces each value with a numbered tag. Safest, but harder to read."}</p>
              <h5>Detect <span className="muted" style={{ fontWeight: 400 }}>· {on}/{TOGGLES.length}</span></h5>
              <div className="field-grid">
                {TOGGLES.map((t) => (
                  <label key={t.key} className="field">
                    <span>{t.label}</span>
                    <input type="checkbox" className="switch" checked={options[t.key] as boolean}
                      onChange={(e) => setOptions({ ...options, [t.key]: e.target.checked })} />
                  </label>
                ))}
              </div>
              <p className="insp-note">Passwords, tokens, API keys, JWTs, private keys and URL credentials are always hidden.</p>
            </div>
          </div>
        )}

        <button className="pb-send" disabled={busy || !value.trim()} onClick={onSend} title="Sanitize (Enter)">
          <IArrowUp size={16} />
        </button>
      </div>
      <div className="pb-hint">
        <span><kbd>Enter</kbd> scrub · <kbd>Shift</kbd>+<kbd>Enter</kbd> new line · <kbd>Ctrl</kbd>+<kbd>K</kbd> focus</span>
        <span>{value.length ? `${value.length.toLocaleString()} chars` : "Nothing leaves this machine"}</span>
      </div>
    </div>
  );
}
