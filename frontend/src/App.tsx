import { useCallback, useEffect, useState } from "react";
import { api, type Conversation, type MappingItem, type Message, type Options, type Template, type TemplateInfo } from "./api/client";
import { IChat, IEdit, IGear, ILock, IPlus, IRestore, IRules, ISearch, ITrash } from "./components/Icons";
import Logo from "./components/Logo";
import PromptBar from "./components/PromptBar";
import ThemeToggle, { type Theme } from "./components/ThemeToggle";
import { SAMPLES } from "./lib/samples";
import ChatView from "./views/ChatView";
import RestoreView from "./views/RestoreView";
import RulesView from "./views/RulesView";
import SettingsView, { type SettingsFocus } from "./views/SettingsView";

type View = "chat" | "rules" | "restore" | "settings";

const DEFAULT_OPTIONS: Options = {
  ip_mode: "partial", mask_style: "partial", projects: true, keep_loopback: true, ips: true, macs: true,
  emails: true, hosts: true, entropy: true, use_saved_rules: true,
};
const FALLBACK_TEMPLATES: TemplateInfo[] = [
  { id: "troubleshoot", label: "Troubleshoot", description: "" },
  { id: "explain", label: "Explain", description: "" },
  { id: "review", label: "Review", description: "" },
  { id: "generate", label: "Generate", description: "" },
  { id: "raw", label: "Raw", description: "" },
];

function usePersisted<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : initial; } catch { return initial; }
  });
  return [v, (nv: T) => { setV(nv); localStorage.setItem(key, JSON.stringify(nv)); }];
}

const mergeMapping = (a: MappingItem[] = [], b: MappingItem[] = []) =>
  [...new Map([...a, ...b].map((x) => [x.placeholder, x])).values()];

function Mark() {
  return <div className="mark"><Logo size={52} /></div>;
}

export default function App() {
  const [theme, setTheme] = usePersisted<Theme>("ps.theme.v2", "light");
  const [view, setView] = useState<View>("chat");
  const [settingsFocus, setSettingsFocus] = useState<SettingsFocus>();
  const openSettings = (f?: SettingsFocus) => { setSettingsFocus(f); setView("settings"); };
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState("");
  const [templates, setTemplates] = useState<TemplateInfo[]>(FALLBACK_TEMPLATES);
  const [template, setTemplate] = usePersisted<Template>("ps.template", "troubleshoot");
  const [storedOptions, setOptions] = usePersisted<Options>("ps.options", DEFAULT_OPTIONS);
  const options = { ...DEFAULT_OPTIONS, ...storedOptions };
  // Secrets live ONLY in memory: raw inputs and placeholder mappings.
  const [raw, setRaw] = useState<Record<number, string>>({});
  const [timings, setTimings] = useState<Record<number, number>>({});
  const [mappings, setMappings] = useState<Record<number, MappingItem[]>>({});
  const [renaming, setRenaming] = useState<number | null>(null);
  const [search, setSearch] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; err?: boolean } | null>(null);

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);

  const notify = useCallback((msg: string, err?: boolean) => {
    setToast({ msg, err });
    setTimeout(() => setToast(null), 2600);
  }, []);

  const loadConvs = useCallback(() => api.listConversations().then(setConvs).catch((e) => notify(e.message, true)), [notify]);

  useEffect(() => {
    loadConvs();
    api.templates().then((t) => {
      const order = ["troubleshoot", "explain", "review", "generate", "raw"];
      setTemplates([...t].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)));
    }).catch(() => { /* keep fallback */ });
  }, [loadConvs]);

  const open = async (id: number) => {
    setView("chat");
    setActiveId(id);
    setLoading(true);
    try { setMessages((await api.getConversation(id)).messages); }
    catch (e) { notify((e as Error).message, true); }
    finally { setLoading(false); }
  };

  const newChat = () => { setView("chat"); setActiveId(null); setMessages([]); setInput(""); };

  const send = async () => {
    const text = input;
    if (!text.trim() || busy) return;
    setBusy(true);
    const t0 = performance.now();
    try {
      let id = activeId;
      if (id === null) {
        id = (await api.createConversation()).id;
        setActiveId(id);
      }
      const msg = await api.sendMessage(id, text, template, options, mappings[id] ?? []);
      const ms = performance.now() - t0;
      setMessages((ms0) => [...ms0, msg]);
      setRaw((r) => ({ ...r, [msg.id]: text }));
      setTimings((t) => ({ ...t, [msg.id]: ms }));
      setMappings((m) => ({ ...m, [id!]: mergeMapping(m[id!], msg.mapping) }));
      setInput("");
      loadConvs();
    } catch (e) {
      notify((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const deleteMessage = async (m: Message) => {
    await api.deleteMessage(m.conversation_id, m.id);
    setMessages((ms) => ms.filter((x) => x.id !== m.id));
    loadConvs();
  };

  const deleteConv = async (c: Conversation) => {
    if (!confirm(`Delete “${c.title}”?`)) return;
    await api.deleteConversation(c.id);
    if (c.id === activeId) newChat();
    setMappings((m) => { const n = { ...m }; delete n[c.id]; return n; });
    loadConvs();
  };

  const rename = async (c: Conversation, title: string) => {
    setRenaming(null);
    if (title.trim() && title !== c.title) { await api.renameConversation(c.id, title.trim()); loadConvs(); }
  };

  const clearAll = async () => {
    if (!confirm("Delete all chats? Rules are kept.")) return;
    const r = await api.deleteAllConversations();
    newChat(); setMappings({}); loadConvs();
    notify(`Deleted ${r.deleted} chat${r.deleted === 1 ? "" : "s"}`);
  };

  const active = convs.find((c) => c.id === activeId);
  const shown = search ? convs.filter((c) => c.title.toLowerCase().includes(search.toLowerCase())) : convs;

  return (
    <div className="frame">
      <aside className="side">
        <div className="side-top">
          <Mark />
          <ThemeToggle theme={theme} setTheme={setTheme} />
        </div>
        <h1>Safe prompts for <span>AI-native DevOps.</span></h1>
        <div className="divider" />

        <p className="side-label">Workspace</p>
        <nav className="nav">
          <button className="nav-item" onClick={newChat}><IPlus size={15} />New chat</button>
          <button className={`nav-item ${view === "chat" ? "on" : ""}`} onClick={() => setView("chat")}><IChat size={15} />Sanitize</button>
          <button className={`nav-item ${view === "rules" ? "on" : ""}`} onClick={() => setView("rules")}><IRules size={15} />Rules</button>
          <button className={`nav-item ${view === "restore" ? "on" : ""}`} onClick={() => setView("restore")}><IRestore size={15} />Restore answer</button>
          <button className={`nav-item ${view === "settings" ? "on" : ""}`} onClick={() => openSettings()}><IGear size={15} />Settings</button>
        </nav>

        <div className="divider" />
        <p className="side-label">
          Chats
          <button className="icon-btn" title="Search chats" onClick={() => setSearch(search === null ? "" : null)}><ISearch size={13} /></button>
        </p>
        {search !== null && (
          <input className="search-mini" autoFocus placeholder="Search chats…" value={search}
            onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setSearch(null)} />
        )}
        <div className="chats nav">
          {shown.length === 0 && <span className="muted small" style={{ padding: "4px 8px" }}>{search ? "No matches" : "No chats yet"}</span>}
          {shown.map((c) => (
            <div key={c.id} role="button" tabIndex={0}
              className={`nav-item chat-item ${c.id === activeId && view === "chat" ? "on" : ""}`}
              onClick={() => open(c.id)} onKeyDown={(e) => e.key === "Enter" && open(c.id)}>
              {renaming === c.id ? (
                <input className="search-mini" style={{ margin: 0 }} defaultValue={c.title} autoFocus onClick={(e) => e.stopPropagation()}
                  onBlur={(e) => rename(c, e.target.value)}
                  onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setRenaming(null); }} />
              ) : (
                <>
                  <span className="title">{c.title}</span>
                  <span className="count">{c.message_count}</span>
                  <span className="acts" onClick={(e) => e.stopPropagation()}>
                    <button className="icon-btn" title="Rename" onClick={() => setRenaming(c.id)}><IEdit size={13} /></button>
                    <button className="icon-btn danger" title="Delete" onClick={() => deleteConv(c)}><ITrash size={13} /></button>
                  </span>
                </>
              )}
            </div>
          ))}
        </div>

        <div className="side-foot">
          <b>Local only <ILock size={13} /></b>
          <p>Raw text and real values never touch disk. Only sanitized prompts are saved.</p>
          {convs.length > 0 && <button className="btn btn-soft" onClick={clearAll}>Clear history</button>}
        </div>
      </aside>

      <main className="main">
        <div className="scroll">
          {view === "chat" && (
            <ChatView messages={messages} raw={raw} timings={timings}
              mapping={activeId !== null ? mappings[activeId] : undefined}
              busy={busy} loading={loading} onSample={setInput} onDelete={deleteMessage}
              onRestore={() => setView("restore")} onSettings={openSettings} />
          )}
          {view === "rules" && <RulesView notify={notify} />}
          {view === "settings" && <SettingsView key={settingsFocus ?? "top"} focus={settingsFocus} />}
          {view === "restore" && (
            <RestoreView mapping={activeId !== null ? mappings[activeId] ?? [] : []} title={active?.title} notify={notify} />
          )}
        </div>
        {view === "chat" && (
          <PromptBar value={input} onChange={setInput} onSend={send} busy={busy}
            template={template} setTemplate={setTemplate} templates={templates}
            options={options} setOptions={setOptions} resetOptions={() => setOptions(DEFAULT_OPTIONS)}
            samples={SAMPLES} onSample={setInput} />
        )}
      </main>

      {toast && <div className={`toast ${toast.err ? "err" : ""}`}><i />{toast.msg}</div>}
    </div>
  );
}
