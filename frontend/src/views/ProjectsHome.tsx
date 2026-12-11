import { useState } from "react";
import { IFolder, IKey, ILock, INote, IPlus, IShield, IUpload, IUsers } from "../components/Icons";
import Logo from "../components/Logo";
import Section from "../components/Section";
import { ago, type Project } from "../lib/vault";

export default function ProjectsHome({ projects, username, onOpen, onCreate, onSanitizer }: {
  projects: Project[] | null; username: string; onOpen: (id: number) => void;
  onCreate: (name: string) => Promise<void>; onSanitizer: () => void;
}) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const create = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try { await onCreate(name.trim()); setName(""); } finally { setBusy(false); }
  };

  if (projects && projects.length === 0) {
    return (
      <div className="home">
        <Logo size={64} />
        <h2 className="home-title">Welcome, {username}</h2>
        <p className="home-sub">Create a project to keep runbooks, credentials and config files together, encrypted end-to-end and shareable with your team.</p>
        <div className="add-bar" style={{ maxWidth: 460 }}>
          <input className="input" placeholder="Project name, e.g. Production cluster" value={name} autoFocus
            onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && create()} />
          <button className="btn btn-blue" onClick={create} disabled={!name.trim() || busy}><IPlus size={14} />Create</button>
        </div>
        <div className="pills" style={{ marginTop: 22 }}>
          <span className="pill static"><INote size={14} />Markdown notes</span>
          <span className="pill static"><IKey size={14} />Credentials</span>
          <span className="pill static"><IUpload size={14} />Any file</span>
          <span className="pill static"><IUsers size={14} />Viewer / editor sharing</span>
        </div>
        <div className="home-links"><button className="link-btn" onClick={onSanitizer}><IShield size={13} />Open Prompt Sanitizer</button></div>
      </div>
    );
  }

  return (
    <Section n={1} title="Projects" desc="Everything inside is encrypted in your browser before it's saved.">
      <div className="add-bar" style={{ marginBottom: 16 }}>
        <input className="input" placeholder="New project name…" value={name}
          onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && create()} />
        <button className="btn btn-blue" onClick={create} disabled={!name.trim() || busy}><IPlus size={14} />New project</button>
      </div>
      {projects === null ? <div className="empty-row">Decrypting…</div> : (
        <div className="proj-grid">
          {projects.map((p) => (
            <button key={p.id} className="proj-card" onClick={() => onOpen(p.id)}>
              <div className="proj-top"><span className="proj-icon"><IFolder size={17} /></span>
                <span className={`tag ${p.role === "owner" ? "t-orange" : p.role === "editor" ? "t-blue" : "t-gray"}`}>{p.role}</span></div>
              <b>{p.name}</b>
              <span className="muted small">{p.resources} item{p.resources === 1 ? "" : "s"} · {p.members > 1 ? <><IUsers size={12} /> {p.members}</> : <><ILock size={12} /> private</>}</span>
              <span className="faint small">{p.role === "owner" ? "" : `by ${p.owner} · `}updated {ago(p.updated_at)}</span>
            </button>
          ))}
        </div>
      )}
    </Section>
  );
}
