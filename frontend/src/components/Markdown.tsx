import { useEffect, useMemo, useRef, type KeyboardEvent, type MouseEvent } from "react";
import { renderMarkdown } from "../lib/markdown";
import { copyText } from "./Copy";
import Seg from "./Seg";

/** Rendered, sanitized markdown with heading anchors and copy buttons on code blocks. */
export function MarkdownView({ source, className = "" }: { source: string; className?: string }) {
  const html = useMemo(() => renderMarkdown(source), [source]);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    ref.current?.querySelectorAll("pre").forEach((pre) => {
      if (pre.querySelector(".md-copy")) return;
      const b = document.createElement("button");
      b.className = "md-copy";
      b.type = "button";
      b.textContent = "Copy";
      b.onclick = async () => {
        await copyText(pre.querySelector("code")?.textContent ?? "");
        b.textContent = "Copied";
        setTimeout(() => (b.textContent = "Copy"), 1200);
      };
      pre.appendChild(b);
    });
  }, [html]);

  // in-page anchors scroll inside the note instead of changing the URL
  const onClick = (e: MouseEvent) => {
    const a = (e.target as HTMLElement).closest("a");
    const href = a?.getAttribute("href");
    if (href?.startsWith("#")) {
      e.preventDefault();
      ref.current?.querySelector(`[id="${CSS.escape(href.slice(1))}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  return source.trim()
    ? <div ref={ref} className={`md ${className}`} onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />
    : <div className={`md md-empty ${className}`}>Nothing here yet.</div>;
}

export type EditorMode = "edit" | "split" | "preview";

type Action = { label: string; title: string; run: (sel: string) => [string, number?, number?] };
const wrap = (l: string, r = l, ph = "text"): Action["run"] => (s) => [`${l}${s || ph}${r}`, l.length, (s || ph).length];
const line = (p: string): Action["run"] => (s) => [(s || "item").split("\n").map((x, i) => p.replace("#", String(i + 1)) + x).join("\n")];
const ACTIONS: Action[] = [
  { label: "H", title: "Heading", run: line("## ") },
  { label: "B", title: "Bold (Ctrl+B)", run: wrap("**") },
  { label: "I", title: "Italic (Ctrl+I)", run: wrap("_") },
  { label: "S", title: "Strikethrough", run: wrap("~~") },
  { label: "</>", title: "Inline code", run: wrap("`", "`", "code") },
  { label: "{ }", title: "Code block", run: (s) => ["```bash\n" + (s || "command") + "\n```", 8, (s || "command").length] },
  { label: "🔗", title: "Link (Ctrl+K)", run: (s) => [`[${s || "text"}](https://)`, (s || "text").length + 3, 8] },
  { label: "•", title: "Bullet list", run: line("- ") },
  { label: "1.", title: "Numbered list", run: line("#. ") },
  { label: "☑", title: "Checklist", run: line("- [ ] ") },
  { label: "❝", title: "Quote", run: line("> ") },
  { label: "▦", title: "Table", run: () => ["| Column | Column |\n|--------|--------|\n| value  | value  |\n"] },
  { label: "—", title: "Divider", run: () => ["\n---\n"] },
];

/** Markdown editor: toolbar, keyboard shortcuts, Edit / Split / Preview. */
export function MarkdownEditor({ value, onChange, mode, setMode, onSave, readOnly, minHeight = 420 }: {
  value: string; onChange: (v: string) => void; mode: EditorMode; setMode: (m: EditorMode) => void;
  onSave?: () => void; readOnly?: boolean; minHeight?: number;
}) {
  const ta = useRef<HTMLTextAreaElement>(null);

  const apply = (a: Action) => {
    const el = ta.current;
    if (!el) return;
    const { selectionStart: s, selectionEnd: e } = el;
    const [text, selOff, selLen] = a.run(value.slice(s, e));
    onChange(value.slice(0, s) + text + value.slice(e));
    requestAnimationFrame(() => {
      el.focus();
      if (selOff !== undefined) el.setSelectionRange(s + selOff, s + selOff + (selLen ?? 0));
      else el.setSelectionRange(s + text.length, s + text.length);
    });
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key === "s") { e.preventDefault(); onSave?.(); return; }
    if (mod && e.key === "b") { e.preventDefault(); apply(ACTIONS[1]); return; }
    if (mod && e.key === "i") { e.preventDefault(); apply(ACTIONS[2]); return; }
    if (mod && e.key === "k") { e.preventDefault(); apply(ACTIONS[6]); return; }
    const el = e.currentTarget;
    if (e.key === "Tab") {
      e.preventDefault();
      const s = el.selectionStart;
      onChange(value.slice(0, s) + "  " + value.slice(el.selectionEnd));
      requestAnimationFrame(() => el.setSelectionRange(s + 2, s + 2));
    }
    if (e.key === "Enter" && !e.shiftKey) {   // continue lists
      const s = el.selectionStart;
      const cur = value.slice(value.lastIndexOf("\n", s - 1) + 1, s);
      const m = cur.match(/^(\s*)([-*+] \[[ x]\] |[-*+] |(\d+)\. |> )/);
      if (!m) return;
      e.preventDefault();
      if (cur.trim() === m[2].trim()) {     // empty item → end the list
        const start = s - cur.length;
        onChange(value.slice(0, start) + value.slice(s));
        requestAnimationFrame(() => el.setSelectionRange(start, start));
        return;
      }
      const next = m[3] ? `${m[1]}${+m[3] + 1}. ` : m[1] + m[2].replace("[x]", "[ ]");
      onChange(value.slice(0, s) + "\n" + next + value.slice(el.selectionEnd));
      requestAnimationFrame(() => el.setSelectionRange(s + 1 + next.length, s + 1 + next.length));
    }
  };

  if (readOnly) return <MarkdownView source={value} className="md-page" />;

  return (
    <div className={`md-editor mode-${mode}`}>
      <div className="md-toolbar">
        {mode !== "preview" && ACTIONS.map((a) => (
          <button key={a.title} className="tb-btn" title={a.title} onMouseDown={(e) => e.preventDefault()} onClick={() => apply(a)}>{a.label}</button>
        ))}
        <Seg className="md-modes" value={mode} onChange={setMode}
          options={[{ id: "edit", label: "Write" }, { id: "split", label: "Split" }, { id: "preview", label: "Preview" }]} />
      </div>
      <div className="md-panes" style={{ minHeight }}>
        {mode !== "preview" && (
          <textarea ref={ta} className="md-input" value={value} spellCheck={false} placeholder="Write markdown…"
            onChange={(e) => onChange(e.target.value)} onKeyDown={onKey} />
        )}
        {mode !== "edit" && <div className="md-preview"><MarkdownView source={value} /></div>}
      </div>
    </div>
  );
}
