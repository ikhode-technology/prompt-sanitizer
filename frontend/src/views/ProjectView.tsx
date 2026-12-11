import { useEffect, useRef, useState, type DragEvent } from "react";
import { api, type Kind } from "../api/client";
import { IDownload, IEdit, IFile, IImage, IKey, INote, IPlus, ISearch, ITrash, IUpload, IUsers } from "../components/Icons";
import Section from "../components/Section";
import { fromB64, open, seal, sealJSON, sealText } from "../lib/crypto";
import { MD_TEMPLATE } from "../lib/markdown";
import {
  ago, decryptResources, EMPTY_CREDENTIAL, fmtSize, isImage, projectKey, sealMeta,
  type Project, type Resource, type Vault,
} from "../lib/vault";
import ResourceView from "./ResourceView";
import ShareDialog from "./ShareDialog";

const MAX_FILE = 50 * 1024 * 1024;

export function kindIcon(r: Pick<Resource, "kind" | "meta">, size = 15) {
  if (r.kind === "note") return <INote size={size} />;
  if (r.kind === "credential") return <IKey size={size} />;
  return isImage(r.meta) ? <IImage size={size} /> : <IFile size={size} />;
}
const KIND_TAG: Record<Kind, [string, string]> = { note: ["Note", "t-blue"], credential: ["Credential", "t-orange"], file: ["File", "t-gray"] };

export default function ProjectView({ vault, project, resourceId, openResource, onChanged, onGone, onSanitize, notify }: {
  vault: Vault; project: Project; resourceId: number | null; openResource: (id: number | null) => void;
  onChanged: () => void; onGone: () => void; onSanitize: (text: string) => void; notify: (m: string, err?: boolean) => void;
}) {
  const [items, setItems] = useState<Resource[] | null>(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Kind | "all">("all");
  const [share, setShare] = useState(false);
  const [drag, setDrag] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const canEdit = project.role !== "viewer";

  const load = async () => {
    try {
      const key = await projectKey(vault, project);
      setItems(await decryptResources(key, await api.listResources(project.id)));
    } catch (e) {
      if ((e as { status?: number }).status === 404) onGone();
      else notify((e as Error).message, true);
    }
  };
  useEffect(() => { setItems(null); load(); }, [project.id]);

  const create = async (kind: "note" | "credential") => {
    try {
      const key = await projectKey(vault, project);
      const title = kind === "note" ? "Untitled note" : "New credential";
      const row = await api.createResource(project.id, kind, await sealMeta(key, { title }));
      const body = kind === "note" ? await sealText(key, MD_TEMPLATE) : await sealJSON(key, EMPTY_CREDENTIAL);
      await api.putContent(row.id, fromB64(body), row.version);
      onChanged();
      await load();
      openResource(row.id);
    } catch (e) { notify((e as Error).message, true); }
  };

  const upload = async (files: FileList | File[]) => {
    const list = [...files];
    if (!list.length || !canEdit) return;
    const key = await projectKey(vault, project);
    let ok = 0;
    for (const f of list) {
      if (f.size > MAX_FILE) { notify(`${f.name} is over 50 MB`, true); continue; }
      setUploading(`Encrypting ${f.name}…`);
      try {
        const meta = { title: f.name, mime: f.type || (/\.md$/i.test(f.name) ? "text/markdown" : ""), size: f.size };
        const row = await api.createResource(project.id, "file", await sealMeta(key, meta));
        await api.putContent(row.id, await seal(key, new Uint8Array(await f.arrayBuffer())), row.version);
        ok++;
      } catch (e) { notify(`${f.name}: ${(e as Error).message}`, true); }
    }
    setUploading(null);
    if (ok) { notify(`${ok} file${ok > 1 ? "s" : ""} encrypted & uploaded`); onChanged(); load(); }
  };

  const remove = async (r: Resource) => {
    if (!confirm(`Delete “${r.meta.title}”? This can't be undone.`)) return;
    try { await api.deleteResource(r.id); load(); onChanged(); } catch (e) { notify((e as Error).message, true); }
  };

  const download = async (r: Resource) => {
    try {
      const bytes = await open(await projectKey(vault, project), await api.getContent(r.id));
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: r.meta.mime || "application/octet-stream" }));
      const a = Object.assign(document.createElement("a"), { href: url, download: r.meta.title });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (e) { notify((e as Error).message, true); }
  };

  const renameProject = async () => {
    const name = prompt("Project name", project.name)?.trim();
    if (!name || name === project.name) return;
    try { await api.renameProject(project.id, await sealText(await projectKey(vault, project), name)); onChanged(); }
    catch (e) { notify((e as Error).message, true); }
  };
  const deleteProject = async () => {
    if (prompt(`Type the project name to delete it and everything inside:\n${project.name}`) !== project.name) return;
    try { await api.deleteProject(project.id); notify("Project deleted"); onGone(); } catch (e) { notify((e as Error).message, true); }
  };

  const onDrop = (e: DragEvent) => { e.preventDefault(); setDrag(false); upload(e.dataTransfer.files); };

  const current = items?.find((r) => r.id === resourceId);
  if (resourceId !== null && current) {
    return (
      <ResourceView key={current.id} vault={vault} project={project} resource={current} notify={notify} onSanitize={onSanitize}
        onBack={() => openResource(null)} onSaved={() => { load(); onChanged(); }} />
    );
  }

  const shown = (items ?? []).filter((r) => (filter === "all" || r.kind === filter) &&
    (!q || r.meta.title.toLowerCase().includes(q.toLowerCase())));
  const count = (k: Kind) => (items ?? []).filter((r) => r.kind === k).length;

  return (
    <div onDragOver={(e) => { if (canEdit && e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDrag(true); } }}
      onDragLeave={(e) => e.currentTarget === e.target && setDrag(false)} onDrop={onDrop} className={drag ? "dropping" : ""}>
      <Section n={1} title={project.name}
        desc={<>{project.role === "owner" ? "Owned by you" : `Shared by ${project.owner}`} · <span className="role-tag">{project.role}</span></>}
        actions={<>
          <button className="btn btn-soft" onClick={() => setShare(true)}><IUsers size={14} />{project.role === "owner" ? "Share" : "Members"}<span className="count">{project.members}</span></button>
          {project.role === "owner" && <>
            <button className="icon-btn" title="Rename project" onClick={renameProject}><IEdit size={14} /></button>
            <button className="icon-btn danger" title="Delete project" onClick={deleteProject}><ITrash size={14} /></button>
          </>}
        </>}>
        <div className="res-toolbar">
          <div className="search-box"><ISearch size={14} /><input placeholder="Search this project…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <div className="filters" style={{ margin: 0 }}>
            <button className={`filter ${filter === "all" ? "on" : ""}`} onClick={() => setFilter("all")}>All <span className="n">{items?.length ?? 0}</span></button>
            {(["note", "credential", "file"] as Kind[]).map((k) => (
              <button key={k} className={`filter ${filter === k ? "on" : ""}`} onClick={() => setFilter(k)}>{KIND_TAG[k][0]}s <span className="n">{count(k)}</span></button>
            ))}
          </div>
          {canEdit && (
            <div className="row" style={{ marginLeft: "auto" }}>
              <button className="btn btn-outline" onClick={() => create("note")}><INote size={14} />Note</button>
              <button className="btn btn-outline" onClick={() => create("credential")}><IKey size={14} />Credential</button>
              <button className="btn btn-blue" onClick={() => fileIn.current?.click()}><IUpload size={14} />Upload</button>
              <input ref={fileIn} type="file" multiple hidden onChange={(e) => { if (e.target.files) upload(e.target.files); e.target.value = ""; }} />
            </div>
          )}
        </div>

        {uploading && <div className="upload-note"><span className="pixels">{Array.from({ length: 9 }, (_, i) => <i key={i} style={{ animationDelay: `${i * 0.08}s` }} />)}</span>{uploading}</div>}

        {items === null ? <div className="empty-row">Decrypting…</div> : shown.length === 0 ? (
          <div className="res-empty">
            {items.length === 0 ? (
              <>
                <b>This project is empty</b>
                <span className="muted">{canEdit ? "Add a markdown note, a credential, or drop files here. Everything is encrypted before upload." : "Nothing has been added yet."}</span>
                {canEdit && <div className="row"><button className="pill" onClick={() => create("note")}><INote size={14} />Markdown note</button>
                  <button className="pill" onClick={() => create("credential")}><IKey size={14} />Credential</button>
                  <button className="pill" onClick={() => fileIn.current?.click()}><IUpload size={14} />Upload files</button></div>}
              </>
            ) : <span className="muted">No matches</span>}
          </div>
        ) : (
          <div className="res-list">
            {shown.map((r) => (
              <div key={r.id} className="res-row" role="button" tabIndex={0} onClick={() => openResource(r.id)} onKeyDown={(e) => e.key === "Enter" && openResource(r.id)}>
                <span className={`res-icon k-${r.kind}`}>{kindIcon(r)}</span>
                <span className="res-title">{r.meta.title}</span>
                <span className={`tag ${KIND_TAG[r.kind][1]}`}>{KIND_TAG[r.kind][0]}</span>
                <span className="res-meta">{r.kind === "file" ? fmtSize(r.meta.size) : ""}</span>
                <span className="res-meta">{r.updated_by ? `${r.updated_by} · ` : ""}{ago(r.updated_at)}</span>
                <span className="acts" onClick={(e) => e.stopPropagation()}>
                  {r.kind === "file" && <button className="icon-btn" title="Download (decrypted)" onClick={() => download(r)}><IDownload size={14} /></button>}
                  {canEdit && <button className="icon-btn danger" title="Delete" onClick={() => remove(r)}><ITrash size={14} /></button>}
                </span>
              </div>
            ))}
          </div>
        )}
        {canEdit && items !== null && <div className="drop-hint"><IPlus size={12} /> Drop files anywhere on this page to encrypt & upload (max 50 MB each)</div>}
      </Section>
      {share && <ShareDialog vault={vault} project={project} notify={notify} onClose={() => setShare(false)} onChanged={onChanged}
        onLeft={() => { setShare(false); notify("You left the project"); onGone(); }} />}
    </div>
  );
}
