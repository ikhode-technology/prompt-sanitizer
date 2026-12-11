import { useCallback, useEffect, useRef, useState } from "react";
import {
  api, getToken, setToken, type Conversation, type MappingItem, type Message, type Options, type Template,
  type TemplateInfo, type User,
} from "./api/client";
import {
  IChat, IEdit, IFolder, IGear, IGrid, ILock, ILogout, IPlus, IRestore, IRules, ISearch, IShield, ITrash, IUsers,
} from "./components/Icons";
import Logo from "./components/Logo";
import PromptBar from "./components/PromptBar";
import ThemeToggle, { type Theme } from "./components/ThemeToggle";
import { SAMPLES } from "./lib/samples";
import { createProject, decryptProjects, type Project, type Vault } from "./lib/vault";
import AuthView from "./views/AuthView";
import ChatView from "./views/ChatView";
import ProjectsHome from "./views/ProjectsHome";
import ProjectView from "./views/ProjectView";
import RestoreView from "./views/RestoreView";
import RulesView from "./views/RulesView";
import SettingsView, { type SettingsFocus } from "./views/SettingsView";

type View = "projects" | "project" | "chat" | "rules" | "restore" | "settings";
interface Route { view: View; pid?: number; rid?: number }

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

// ---------- hash routing: #/p/3/r/12, #/sanitize, #/settings ----------
function parseHash(): Route {
  const h = location.hash.replace(/^#\/?/, "");
  const m = h.match(/^p\/(\d+)(?:\/r\/(\d+))?$/);
  if (m) return { view: "project", pid: +m[1], rid: m[2] ? +m[2] : undefined };
  const v = ({ sanitize: "chat", rules: "rules", restore: "restore", settings: "settings" } as Record<string, View>)[h];
  return { view: v ?? "projects" };
}
function toHash(r: Route): string {
  if (r.view === "project") return `#/p/${r.pid}${r.rid ? `/r/${r.rid}` : ""}`;
  return `#/${({ projects: "", chat: "sanitize", rules: "rules", restore: "restore", settings: "settings" } as Record<string, string>)[r.view] ?? ""}`;
}

export default function App() {
  const [theme, setTheme] = usePersisted<Theme>("ps.theme.v2", "light");
  const [vault, setVault] = useState<Vault | null>(null);
  const [lockedUser, setLockedUser] = useState<User | null>(null);
  const [booting, setBooting] = useState(!!getToken());
  const [autolock, setAutolock] = usePersisted<number>("cv.autolock", 15);
  const lastActive = useRef(Date.now());

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);

  const signOutLocal = useCallback(() => { setToken(null); setVault(null); setLockedUser(null); }, []);
  const signOut = async () => { try { await api.logout(); } catch { /* already gone */ } signOutLocal(); };
  const lock = useCallback(() => {
    setVault((v) => { if (v) { v.keys.clear(); setLockedUser(v.user); } return null; });
  }, []);

  useEffect(() => {
    if (getToken()) api.me().then(setLockedUser).catch(signOutLocal).finally(() => setBooting(false));
    const h = () => signOutLocal();
    window.addEventListener("cv:unauthorized", h);
    return () => window.removeEventListener("cv:unauthorized", h);
  }, [signOutLocal]);

  // auto-lock after inactivity: keys are dropped from memory, password needed again
  useEffect(() => {
    if (!vault || !autolock) return;
    const touch = () => { lastActive.current = Date.now(); };
    const evs = ["mousemove", "keydown", "mousedown", "touchstart", "wheel"];
    evs.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const t = setInterval(() => { if (Date.now() - lastActive.current > autolock * 60_000) lock(); }, 15_000);
    return () => { evs.forEach((e) => window.removeEventListener(e, touch)); clearInterval(t); };
  }, [vault, autolock, lock]);

  if (booting) return <div className="auth"><span className="muted">Loading…</span></div>;
  if (!vault) {
    return <AuthView lockedUser={lockedUser} onSignOut={signOut}
      onUnlock={(v) => { lastActive.current = Date.now(); setVault(v); setLockedUser(null); }} />;
  }
  return <Workspace vault={vault} theme={theme} setTheme={setTheme} onLock={lock} onSignOut={signOut}
    autolock={autolock} setAutolock={setAutolock} onUser={(u) => setVault({ ...vault, user: u })} />;
}

function Workspace({ vault, theme, setTheme, onLock, onSignOut, autolock, setAutolock, onUser }: {
  vault: Vault; theme: Theme; setTheme: (t: Theme) => void; onLock: () => void; onSignOut: () => void;
  autolock: number; setAutolock: (m: number) => void; onUser: (u: User) => void;
}) {
  const [route, setRouteState] = useState<Route>(parseHash);
  const setRoute = (r: Route) => { setRouteState(r); const h = toHash(r); if (location.hash !== h) history.pushState(null, "", h); };
  useEffect(() => {
    const h = () => setRouteState(parseHash());
    window.addEventListener("popstate", h);
    return () => window.removeEventListener("popstate", h);
  }, []);
  const view = route.view;
  const [settingsFocus, setSettingsFocus] = useState<SettingsFocus>();
  const openSettings = (f?: SettingsFocus) => { setSettingsFocus(f); setRoute({ view: "settings" }); };

  // ---------- vault projects ----------
  const [projects, setProjects] = useState<Project[] | null>(null);
  const loadProjects = useCallback(async () => {
    try { setProjects(await decryptProjects(vault, await api.listProjects())); } catch (e) { notify((e as Error).message, true); }
  }, [vault]);
  useEffect(() => { loadProjects(); }, [loadProjects]);
  const newProject = async (name: string) => {
    try { const p = await createProject(vault, name); await loadProjects(); setRoute({ view: "project", pid: p.id }); notify("Project created"); }
    catch (e) { notify((e as Error).message, true); }
  };
  const activeProject = projects?.find((p) => p.id === route.pid);

  // ---------- sanitizer (in-memory secrets vanish when the vault locks) ----------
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
  const [raw, setRaw] = useState<Record<number, string>>({});
  const [timings, setTimings] = useState<Record<number, number>>({});
  const [mappings, setMappings] = useState<Record<number, MappingItem[]>>({});
  const [renaming, setRenaming] = useState<number | null>(null);
  const [search, setSearch] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; err?: boolean } | null>(null);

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
    setRoute({ view: "chat" });
    setActiveId(id);
    setLoading(true);
    try { setMessages((await api.getConversation(id)).messages); }
    catch (e) { notify((e as Error).message, true); }
    finally { setLoading(false); }
  };

  const newChat = () => { setRoute({ view: "chat" }); setActiveId(null); setMessages([]); setInput(""); };
  const sanitizeFromVault = (text: string) => { newChat(); setInput(text); };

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
    if (!confirm("Delete all sanitizer chats? Rules are kept.")) return;
    const r = await api.deleteAllConversations();
    newChat(); setMappings({}); loadConvs();
    notify(`Deleted ${r.deleted} chat${r.deleted === 1 ? "" : "s"}`);
  };

  const active = convs.find((c) => c.id === activeId);
  const sanitizerMode = view === "chat" || view === "rules" || view === "restore";
  const q = search?.toLowerCase() ?? "";
  const shownConvs = q ? convs.filter((c) => c.title.toLowerCase().includes(q)) : convs;
  const shownProjects = (projects ?? []).filter((p) => !q || p.name.toLowerCase().includes(q));

  return (
    <div className="frame">
      <aside className="side">
        <div className="side-top">
          <div className="mark"><Logo size={52} /></div>
          <ThemeToggle theme={theme} setTheme={setTheme} />
        </div>
        <h1>Sealbook <span>Encrypted team notebook for notes, secrets & files.</span></h1>
        <div className="divider" />

        <p className="side-label">Vault</p>
        <nav className="nav">
          <button className={`nav-item ${view === "projects" || view === "project" ? "on" : ""}`} onClick={() => setRoute({ view: "projects" })}><IGrid size={15} />Projects</button>
          <button className={`nav-item ${view === "settings" ? "on" : ""}`} onClick={() => openSettings()}><IGear size={15} />Settings</button>
        </nav>
        <p className="side-label" style={{ marginTop: 14 }}>Prompt Sanitizer</p>
        <nav className="nav">
          <button className={`nav-item ${view === "chat" ? "on" : ""}`} onClick={() => setRoute({ view: "chat" })}><IShield size={15} />Sanitize</button>
          <button className={`nav-item ${view === "rules" ? "on" : ""}`} onClick={() => setRoute({ view: "rules" })}><IRules size={15} />Rules</button>
          <button className={`nav-item ${view === "restore" ? "on" : ""}`} onClick={() => setRoute({ view: "restore" })}><IRestore size={15} />Restore answer</button>
        </nav>

        <div className="divider" />
        <p className="side-label">
          {sanitizerMode ? "Chats" : "Projects"}
          <button className="icon-btn" title="Search" onClick={() => setSearch(search === null ? "" : null)}><ISearch size={13} /></button>
          <button className="icon-btn" style={{ marginLeft: 0 }} title={sanitizerMode ? "New chat" : "New project"}
            onClick={() => (sanitizerMode ? newChat() : setRoute({ view: "projects" }))}><IPlus size={13} /></button>
        </p>
        {search !== null && (
          <input className="search-mini" autoFocus placeholder="Search…" value={search}
            onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setSearch(null)} />
        )}
        <div className="chats nav">
          {sanitizerMode ? (
            <>
              {shownConvs.length === 0 && <span className="muted small" style={{ padding: "4px 8px" }}>{search ? "No matches" : "No chats yet"}</span>}
              {shownConvs.map((c) => (
                <div key={c.id} role="button" tabIndex={0}
                  className={`nav-item chat-item ${c.id === activeId && view === "chat" ? "on" : ""}`}
                  onClick={() => open(c.id)} onKeyDown={(e) => e.key === "Enter" && open(c.id)}>
                  {renaming === c.id ? (
                    <input className="search-mini" style={{ margin: 0 }} defaultValue={c.title} autoFocus onClick={(e) => e.stopPropagation()}
                      onBlur={(e) => rename(c, e.target.value)}
                      onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setRenaming(null); }} />
                  ) : (
                    <>
                      <IChat size={14} />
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
              {convs.length > 0 && <button className="link-btn" style={{ marginTop: 6 }} onClick={clearAll}><ITrash size={12} />Clear chat history</button>}
            </>
          ) : (
            <>
              {projects !== null && shownProjects.length === 0 && <span className="muted small" style={{ padding: "4px 8px" }}>{search ? "No matches" : "No projects yet"}</span>}
              {shownProjects.map((p) => (
                <button key={p.id} className={`nav-item chat-item ${p.id === route.pid && view === "project" ? "on" : ""}`}
                  onClick={() => setRoute({ view: "project", pid: p.id })}>
                  <IFolder size={14} />
                  <span className="title">{p.name}</span>
                  {p.members > 1 && <IUsers size={13} />}
                  <span className="count">{p.resources}</span>
                </button>
              ))}
            </>
          )}
        </div>

        <div className="side-foot">
          <div className="user-chip">
            <span className="avatar">{vault.user.username[0].toUpperCase()}</span>
            <div className="grow"><b>{vault.user.username}</b><span className="muted small"><ILock size={11} /> unlocked</span></div>
            <button className="icon-btn" title="Lock vault" onClick={onLock}><ILock size={14} /></button>
            <button className="icon-btn" title="Sign out" onClick={onSignOut}><ILogout size={14} /></button>
          </div>
        </div>
      </aside>

      <main className="main">
        <div className="scroll">
          {view === "projects" && <ProjectsHome projects={projects} username={vault.user.username} onCreate={newProject}
            onOpen={(id) => setRoute({ view: "project", pid: id })} onSanitizer={() => setRoute({ view: "chat" })} />}
          {view === "project" && (activeProject ? (
            <ProjectView key={activeProject.id} vault={vault} project={activeProject} resourceId={route.rid ?? null} notify={notify}
              openResource={(rid) => setRoute({ view: "project", pid: activeProject.id, rid: rid ?? undefined })}
              onChanged={loadProjects} onSanitize={sanitizeFromVault}
              onGone={() => { loadProjects(); setRoute({ view: "projects" }); }} />
          ) : <div className="empty-row">{projects === null ? "Decrypting…" : "Project not found or no access."}</div>)}
          {view === "chat" && (
            <ChatView messages={messages} raw={raw} timings={timings}
              mapping={activeId !== null ? mappings[activeId] : undefined}
              busy={busy} loading={loading} onSample={setInput} onDelete={deleteMessage}
              onRestore={() => setRoute({ view: "restore" })} onSettings={openSettings} />
          )}
          {view === "rules" && <RulesView notify={notify} />}
          {view === "settings" && <SettingsView key={settingsFocus ?? "top"} focus={settingsFocus} vault={vault} onUser={onUser}
            autolock={autolock} setAutolock={setAutolock} onLock={onLock} notify={notify} />}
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
