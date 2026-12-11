import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import CopyBtn, { copyText } from "../components/Copy";
import { IArrowLeft, IDownload, IEye, IEyeOff, ILink, IPlus, ISave, IShield, ITrash, IWand } from "../components/Icons";
import { MarkdownEditor, MarkdownView, type EditorMode } from "../components/Markdown";
import Section from "../components/Section";
import { decodeText, encodeText, generatePassword, open, seal } from "../lib/crypto";
import {
  EMPTY_CREDENTIAL, fmtSize, isImage, isMarkdown, isMedia, isPdf, isText, projectKey, sealMeta,
  type Credential, type Project, type Resource, type Vault,
} from "../lib/vault";
import { StrengthMeter } from "./AuthView";
import { kindIcon } from "./ProjectView";

type Notify = (m: string, err?: boolean) => void;

export default function ResourceView({ vault, project, resource, onBack, onSaved, onSanitize, notify }: {
  vault: Vault; project: Project; resource: Resource; onBack: () => void; onSaved: () => void;
  onSanitize: (text: string) => void; notify: Notify;
}) {
  const canEdit = project.role !== "viewer";
  const [version, setVersion] = useState(resource.version);
  const [title, setTitle] = useState(resource.meta.title);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [text, setText] = useState("");
  const [cred, setCred] = useState<Credential>(EMPTY_CREDENTIAL);
  const [saved, setSaved] = useState({ title: resource.meta.title, text: "", cred: JSON.stringify(EMPTY_CREDENTIAL) });
  const [mode, setMode] = useState<EditorMode>(() => (localStorage.getItem("cv.mdmode") as EditorMode) || "split");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const meta = resource.meta;
  const textual = resource.kind === "note" || (resource.kind === "file" && isText(meta));
  const markdown = resource.kind === "note" || (resource.kind === "file" && isMarkdown(meta));

  const setModeP = (m: EditorMode) => { setMode(m); localStorage.setItem("cv.mdmode", m); };

  useEffect(() => {
    (async () => {
      try {
        const key = await projectKey(vault, project);
        const raw = await api.getContent(resource.id);
        const plain = raw.length ? await open(key, raw) : new Uint8Array();
        setBytes(plain);
        if (resource.kind === "credential") {
          const c = plain.length ? { ...EMPTY_CREDENTIAL, ...JSON.parse(decodeText(plain)) } : EMPTY_CREDENTIAL;
          setCred(c); setSaved((s) => ({ ...s, cred: JSON.stringify(c) }));
        } else if (textual) {
          const t = decodeText(plain);
          setText(t); setSaved((s) => ({ ...s, text: t }));
        }
      } catch (e) { setErr((e as Error).message || "Couldn't decrypt"); }
    })();
  }, [resource.id]);

  const dirty = title !== saved.title || (textual && text !== saved.text) ||
    (resource.kind === "credential" && JSON.stringify(cred) !== saved.cred);

  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const save = useCallback(async () => {
    if (!canEdit || !dirty || busy) return;
    setBusy(true);
    try {
      const key = await projectKey(vault, project);
      const t = title.trim() || "Untitled";
      if (resource.kind === "file" && !textual) {
        const row = await api.updateResourceMeta(resource.id, await sealMeta(key, { ...meta, title: t }), version);
        setVersion(row.version);
      } else {
        const body = resource.kind === "credential" ? encodeText(JSON.stringify(cred)) : encodeText(text);
        const newMeta = resource.kind === "file" ? { ...meta, title: t, size: body.length } : { ...meta, title: t };
        const row = await api.putContent(resource.id, await seal(key, body), version, await sealMeta(key, newMeta));
        setVersion(row.version);
      }
      setTitle(t);
      setSaved({ title: t, text, cred: JSON.stringify(cred) });
      notify("Saved & encrypted");
      onSaved();
    } catch (e) { notify((e as Error).message, true); }
    finally { setBusy(false); }
  }, [canEdit, dirty, busy, title, text, cred, version]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key === "s") { e.preventDefault(); save(); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [save]);

  const back = () => { if (!dirty || confirm("Discard unsaved changes?")) onBack(); };

  const copySanitized = async () => {
    try {
      const r = await api.sanitize(text);
      await copyText(r.sanitized);
      notify(`Copied sanitized text (${r.total} value${r.total === 1 ? "" : "s"} hidden)`);
    } catch (e) { notify((e as Error).message, true); }
  };

  const blobUrl = useMemo(() => bytes && resource.kind === "file"
    ? URL.createObjectURL(new Blob([bytes as BlobPart], { type: meta.mime || "application/octet-stream" })) : null, [bytes]);
  useEffect(() => () => { if (blobUrl) URL.revokeObjectURL(blobUrl); }, [blobUrl]);

  const download = () => {
    if (!blobUrl) return;
    Object.assign(document.createElement("a"), { href: blobUrl, download: title }).click();
  };

  return (
    <Section n={2} title={project.name} className="res-view"
      desc={<>{resource.updated_by ? `Last edited by ${resource.updated_by}` : ""}{!canEdit && " · read-only"}</>}
      actions={<button className="btn btn-soft" onClick={back}><IArrowLeft size={14} />Back</button>}>
      <div className="res-head">
        <span className={`res-icon big k-${resource.kind}`}>{kindIcon(resource, 18)}</span>
        <input className="title-input" value={title} readOnly={!canEdit} onChange={(e) => setTitle(e.target.value)} spellCheck={false} />
        <div className="row">
          {textual && text && <button className="btn btn-outline" onClick={copySanitized} title="Mask secrets with the Prompt Sanitizer, then copy"><IShield size={14} />Copy sanitized</button>}
          {textual && text && <button className="btn btn-outline" onClick={() => onSanitize(text)} title="Open in the Prompt Sanitizer">Sanitize…</button>}
          {resource.kind === "file" && <button className="btn btn-outline" onClick={download} disabled={!blobUrl}><IDownload size={14} />Download</button>}
          {canEdit && <button className="btn btn-blue" onClick={save} disabled={!dirty || busy}><ISave size={14} />{busy ? "Saving…" : dirty ? "Save" : "Saved"}</button>}
        </div>
      </div>

      {err ? <div className="form-err">Couldn't decrypt this item: {err}</div> : bytes === null ? <div className="empty-row">Decrypting…</div> : (
        <>
          {resource.kind === "credential" && <CredentialEditor cred={cred} setCred={setCred} readOnly={!canEdit} mode={mode} setMode={setModeP} onSave={save} />}
          {textual && (markdown
            ? <MarkdownEditor value={text} onChange={setText} mode={mode} setMode={setModeP} onSave={save} readOnly={!canEdit} />
            : canEdit
              ? <textarea className="input textarea code-edit" value={text} spellCheck={false} onChange={(e) => setText(e.target.value)} />
              : <pre className="code-view">{text}</pre>)}
          {resource.kind === "file" && !textual && blobUrl && (
            <div className="file-view">
              {isImage(meta) && <img src={blobUrl} alt={title} />}
              {isPdf(meta) && <iframe src={blobUrl} title={title} />}
              {isMedia(meta) && (meta.mime!.startsWith("video") ? <video src={blobUrl} controls /> : <audio src={blobUrl} controls />)}
              {!isImage(meta) && !isPdf(meta) && !isMedia(meta) && (
                <div className="res-empty"><b>{title}</b><span className="muted">{meta.mime || "Binary file"} · {fmtSize(meta.size)}. No preview for this type.</span>
                  <button className="btn btn-blue" onClick={download}><IDownload size={14} />Download decrypted</button></div>
              )}
            </div>
          )}
        </>
      )}
    </Section>
  );
}

function SecretInput({ value, onChange, readOnly, placeholder }: { value: string; onChange: (v: string) => void; readOnly: boolean; placeholder?: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="secret-input">
      <input className="input mono" type={show ? "text" : "password"} value={value} readOnly={readOnly} placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)} autoComplete="off" spellCheck={false} />
      <button className="icon-btn" type="button" title={show ? "Hide" : "Reveal"} onClick={() => setShow(!show)}>{show ? <IEyeOff size={14} /> : <IEye size={14} />}</button>
      <CopyBtn text={value} label="" className="icon-btn" />
    </div>
  );
}

function CredentialEditor({ cred, setCred, readOnly, mode, setMode, onSave }: {
  cred: Credential; setCred: (c: Credential) => void; readOnly: boolean; mode: EditorMode; setMode: (m: EditorMode) => void; onSave: () => void;
}) {
  const set = (k: keyof Credential, v: unknown) => setCred({ ...cred, [k]: v });
  const setField = (i: number, patch: Partial<Credential["fields"][number]>) =>
    set("fields", cred.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const safeUrl = /^https?:\/\//i.test(cred.url) ? cred.url : null;

  return (
    <div className="cred">
      <label className="cred-row"><span>Username</span>
        <div className="secret-input"><input className="input mono" value={cred.username} readOnly={readOnly} spellCheck={false} autoComplete="off"
          onChange={(e) => set("username", e.target.value)} placeholder="user@example.com" /><CopyBtn text={cred.username} label="" className="icon-btn" /></div>
      </label>
      <label className="cred-row"><span>Password</span>
        <div>
          <div className="row">
            <div className="grow"><SecretInput value={cred.password} onChange={(v) => set("password", v)} readOnly={readOnly} placeholder="••••••••" /></div>
            {!readOnly && <button type="button" className="btn btn-soft" title="Generate a strong password" onClick={() => set("password", generatePassword())}><IWand size={14} />Generate</button>}
          </div>
          {!readOnly && cred.password && <StrengthMeter pw={cred.password} />}
        </div>
      </label>
      <label className="cred-row"><span>URL</span>
        <div className="secret-input"><input className="input mono" value={cred.url} readOnly={readOnly} spellCheck={false}
          onChange={(e) => set("url", e.target.value)} placeholder="https://console.example.com" />
          {safeUrl && <a className="icon-btn" href={safeUrl} target="_blank" rel="noopener noreferrer" title="Open"><ILink size={14} /></a>}</div>
      </label>
      {cred.fields.map((f, i) => (
        <div className="cred-row" key={i}>
          <input className="input field-label" value={f.label} readOnly={readOnly} placeholder="Label" onChange={(e) => setField(i, { label: e.target.value })} />
          <div className="row">
            <div className="grow">{f.secret
              ? <SecretInput value={f.value} onChange={(v) => setField(i, { value: v })} readOnly={readOnly} />
              : <div className="secret-input"><input className="input mono" value={f.value} readOnly={readOnly} onChange={(e) => setField(i, { value: e.target.value })} /><CopyBtn text={f.value} label="" className="icon-btn" /></div>}</div>
            {!readOnly && <>
              <label className="mini-check" title="Hide value"><input type="checkbox" className="switch" checked={f.secret} onChange={(e) => setField(i, { secret: e.target.checked })} />secret</label>
              <button className="icon-btn danger" title="Remove field" onClick={() => set("fields", cred.fields.filter((_, j) => j !== i))}><ITrash size={14} /></button>
            </>}
          </div>
        </div>
      ))}
      {!readOnly && <button className="link-btn" onClick={() => set("fields", [...cred.fields, { label: "", value: "", secret: true }])}><IPlus size={13} />Add field (API key, token, port, …)</button>}
      <div className="cred-notes">
        <span className="muted small">Notes (markdown)</span>
        {readOnly ? <MarkdownView source={cred.notes} className="md-page" />
          : <MarkdownEditor value={cred.notes} onChange={(v) => set("notes", v)} mode={mode} setMode={setMode} onSave={onSave} minHeight={180} />}
      </div>
    </div>
  );
}
