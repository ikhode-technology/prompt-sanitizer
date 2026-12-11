import { useEffect, useState } from "react";
import { api, type MemberRow, type Role } from "../api/client";
import { ITrash, IUser } from "../components/Icons";
import Modal from "../components/Modal";
import { fingerprint, wrapProjectKey } from "../lib/crypto";
import { projectKey, type Project, type Vault } from "../lib/vault";

const ROLE_HELP: Record<Role, string> = {
  owner: "Full control, can share and delete",
  editor: "Can view, add, edit and delete resources",
  viewer: "Can open and copy, can't change anything",
};

/** Share a project: the project key is encrypted to the invitee's public key, in this browser. */
export default function ShareDialog({ vault, project, onClose, onChanged, onLeft, notify }: {
  vault: Vault; project: Project; onClose: () => void; onChanged: () => void; onLeft: () => void;
  notify: (m: string, err?: boolean) => void;
}) {
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [prints, setPrints] = useState<Record<number, string>>({});
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("viewer");
  const [found, setFound] = useState<{ id: number; username: string; public_key: string; fp: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const isOwner = project.role === "owner";

  const load = () => api.listMembers(project.id).then(async (ms) => {
    setMembers(ms);
    const fps: Record<number, string> = {};
    for (const m of ms) fps[m.user_id] = await fingerprint(m.public_key);
    setPrints(fps);
  }).catch((e) => notify(e.message, true));
  useEffect(() => { load(); }, [project.id]);

  const lookup = async () => {
    const u = name.trim().toLowerCase();
    if (!u) return;
    try {
      const pk = await api.lookupUser(u);
      if (members.some((m) => m.user_id === pk.id)) return notify(`${pk.username} already has access`, true);
      setFound({ ...pk, fp: await fingerprint(pk.public_key) });
    } catch (e) { notify((e as Error).message, true); }
  };

  const confirm = async () => {
    if (!found) return;
    setBusy(true);
    try {
      const wrapped = await wrapProjectKey(await projectKey(vault, project), found.public_key);
      await api.addMember(project.id, found.username, role, wrapped);
      notify(`Shared with ${found.username} as ${role}`);
      setFound(null); setName(""); load(); onChanged();
    } catch (e) { notify((e as Error).message, true); }
    finally { setBusy(false); }
  };

  const change = async (m: MemberRow, r: Role) => {
    try { await api.setRole(project.id, m.user_id, r); load(); } catch (e) { notify((e as Error).message, true); }
  };
  const remove = async (m: MemberRow) => {
    const self = m.user_id === vault.user.id;
    if (!window.confirm(self ? "Leave this project? You'll lose access." : `Remove ${m.username}'s access?`)) return;
    try {
      await api.removeMember(project.id, m.user_id);
      if (self) { onLeft(); return; }
      notify(`${m.username} removed`); load(); onChanged();
    } catch (e) { notify((e as Error).message, true); }
  };

  return (
    <Modal title={<>Share “{project.name}”</>} onClose={onClose} wide>
      {isOwner && (
        <div className="share-add">
          {!found ? (
            <div className="add-bar">
              <input className="input" placeholder="Username to share with" value={name} autoFocus spellCheck={false}
                onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && lookup()} />
              <select className="select" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                <option value="viewer">Viewer</option><option value="editor">Editor</option>
              </select>
              <button className="btn btn-blue" onClick={lookup} disabled={!name.trim()}>Next</button>
            </div>
          ) : (
            <div className="share-confirm">
              <div><b>{found.username}</b> · {role}</div>
              <div className="muted small">Their key fingerprint. Ask them to read theirs from <b>Settings → Account</b>; it should match:</div>
              <code className="fp">{found.fp}</code>
              <div className="row">
                <button className="btn btn-blue" onClick={confirm} disabled={busy}>{busy ? "Encrypting…" : "Share"}</button>
                <button className="btn btn-soft" onClick={() => setFound(null)}>Back</button>
              </div>
            </div>
          )}
          <span className="muted small">{ROLE_HELP[role]}. The project key is encrypted to their public key here in your browser.</span>
        </div>
      )}

      <div className="member-list">
        {members.map((m) => (
          <div key={m.user_id} className="member">
            <span className="avatar">{m.username[0]?.toUpperCase() ?? <IUser size={14} />}</span>
            <div className="who">
              <b>{m.username}{m.user_id === vault.user.id && <span className="muted"> (you)</span>}</b>
              <code className="muted small">{prints[m.user_id] ?? "…"}</code>
            </div>
            {isOwner && m.role !== "owner" ? (
              <select className="select" value={m.role} onChange={(e) => change(m, e.target.value as Role)}>
                <option value="viewer">Viewer</option><option value="editor">Editor</option>
              </select>
            ) : <span className={`tag ${m.role === "owner" ? "t-orange" : m.role === "editor" ? "t-blue" : "t-gray"}`}>{m.role}</span>}
            {m.role !== "owner" && (isOwner || m.user_id === vault.user.id) && (
              <button className="icon-btn danger" title={m.user_id === vault.user.id ? "Leave" : "Remove"} onClick={() => remove(m)}><ITrash size={14} /></button>
            )}
          </div>
        ))}
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        Removing someone blocks their access from now on. Anything they already opened could have been copied, so rotate those credentials.
      </p>
    </Modal>
  );
}
