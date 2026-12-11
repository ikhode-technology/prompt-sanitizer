/** In-memory unlocked vault + helpers that turn server rows into decrypted objects. */
import { api, type ProjectRow, type ResourceRow, type User } from "../api/client";
import { newProjectKey, openJSON, openText, sealJSON, sealText, unwrapProjectKey, wrapProjectKey } from "./crypto";

export interface Vault {
  user: User;
  privateKey: CryptoKey;          // non-extractable; lives only in this tab's memory
  keys: Map<number, CryptoKey>;   // project id → project key
}

export interface Project extends ProjectRow { name: string }

export interface ResourceMeta { title: string; mime?: string; size?: number; url?: string; tags?: string[] }
export interface Resource extends ResourceRow { meta: ResourceMeta }

export interface CredField { label: string; value: string; secret: boolean }
export interface Credential { username: string; password: string; url: string; notes: string; fields: CredField[] }
export const EMPTY_CREDENTIAL: Credential = { username: "", password: "", url: "", notes: "", fields: [] };

export async function projectKey(v: Vault, p: ProjectRow): Promise<CryptoKey> {
  let k = v.keys.get(p.id);
  if (!k) {
    k = await unwrapProjectKey(p.wrapped_key, v.privateKey);
    v.keys.set(p.id, k);
  }
  return k;
}

export async function decryptProjects(v: Vault, rows: ProjectRow[]): Promise<Project[]> {
  return Promise.all(rows.map(async (r) => {
    try { return { ...r, name: await openText(await projectKey(v, r), r.enc_name) }; }
    catch { return { ...r, name: "🔒 (can't decrypt)" }; }
  }));
}

export async function createProject(v: Vault, name: string): Promise<Project> {
  const key = await newProjectKey();
  const row = await api.createProject(await sealText(key, name), await wrapProjectKey(key, v.user.public_key));
  v.keys.set(row.id, key);
  return { ...row, name };
}

export async function decryptResources(key: CryptoKey, rows: ResourceRow[]): Promise<Resource[]> {
  return Promise.all(rows.map(async (r) => {
    try { return { ...r, meta: await openJSON<ResourceMeta>(key, r.enc_meta) }; }
    catch { return { ...r, meta: { title: "🔒 (can't decrypt)" } }; }
  }));
}

export const sealMeta = (key: CryptoKey, m: ResourceMeta) => sealJSON(key, m);

const TEXT_EXT = /\.(md|markdown|txt|log|json|ya?ml|toml|ini|cfg|conf|env|sh|bash|zsh|ps1|py|js|ts|tsx|jsx|go|rs|java|kt|rb|php|c|h|cpp|cs|sql|xml|html|css|scss|tf|hcl|tfvars|properties|csv|dockerfile|gitignore|pem|crt|pub)$/i;
export const isText = (m: ResourceMeta) =>
  !!m.mime?.startsWith("text/") || /json|yaml|xml|javascript|x-sh|toml/.test(m.mime ?? "") || TEXT_EXT.test(m.title) ||
  /^(Dockerfile|Makefile|Jenkinsfile|\.env.*)$/i.test(m.title);
export const isMarkdown = (m: ResourceMeta) => /\.(md|markdown)$/i.test(m.title) || m.mime === "text/markdown";
export const isImage = (m: ResourceMeta) => /^image\/(png|jpe?g|gif|webp|avif|bmp|svg\+xml)$/.test(m.mime ?? "");
export const isPdf = (m: ResourceMeta) => m.mime === "application/pdf";
export const isMedia = (m: ResourceMeta) => /^(video|audio)\//.test(m.mime ?? "");

export function fmtSize(n?: number) {
  if (n === undefined) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

/** Server times are UTC; SQLite drops the offset, so treat bare timestamps as UTC. */
export const parseTime = (iso: string) => new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);

export function ago(iso: string) {
  const s = Math.max(0, (Date.now() - parseTime(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return parseTime(iso).toLocaleDateString();
}
