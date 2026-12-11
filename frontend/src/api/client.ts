export type Template = "raw" | "troubleshoot" | "explain" | "review" | "generate";
export type RuleKind = "term" | "domain" | "regex";

export interface MappingItem { placeholder: string; original: string; kind?: string | null }
export interface Finding { type: string; count: number }

export interface Options {
  ip_mode: "partial" | "token";
  mask_style: "partial" | "token";
  projects: boolean;
  keep_loopback: boolean;
  ips: boolean;
  macs: boolean;
  emails: boolean;
  hosts: boolean;
  entropy: boolean;
  use_saved_rules: boolean;
}

export interface Message {
  id: number;
  conversation_id: number;
  template: Template;
  sanitized: string;
  prompt: string;
  findings: Finding[];
  total: number;
  created_at: string;
  mapping?: MappingItem[];
}

export interface Conversation {
  id: number;
  title: string;
  created_at: string;
  updated_at: string;
  message_count: number;
}
export interface ConversationDetail extends Conversation { messages: Message[] }

export interface Rule {
  id: number;
  kind: RuleKind;
  value: string;
  label: string;
  enabled: boolean;
  created_at: string;
}

export interface TemplateInfo { id: Template; label: string; description: string }

// ---------------- session token (sessionStorage: gone when the tab closes) ----------------
let token: string | null = sessionStorage.getItem("cv.token");
export const getToken = () => token;
export function setToken(t: string | null) {
  token = t;
  if (t) sessionStorage.setItem("cv.token", t); else sessionStorage.removeItem("cv.token");
}
const authHeaders = (): Record<string, string> => (token ? { Authorization: `Bearer ${token}` } : {});

async function fail(res: Response): Promise<never> {
  let detail = res.statusText;
  try {
    const j = await res.json();
    detail = typeof j.detail === "string" ? j.detail
      : Array.isArray(j.detail) ? j.detail.map((d: { msg: string }) => d.msg).join(", ") : detail;
  } catch { /* ignore */ }
  if (res.status === 401 && token) window.dispatchEvent(new Event("cv:unauthorized"));
  throw Object.assign(new Error(detail), { status: res.status });
}

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { ...authHeaders(), ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) await fail(res);
  return res.status === 204 ? (undefined as T) : res.json();
}

async function getBytes(url: string): Promise<Uint8Array<ArrayBuffer>> {
  const res = await fetch(url, { headers: authHeaders() });
  if (!res.ok) await fail(res);
  return new Uint8Array(await res.arrayBuffer());
}

async function putBytes<T>(url: string, data: Uint8Array, headers: Record<string, string>): Promise<T> {
  const res = await fetch(url, {
    method: "PUT", body: data as BodyInit,
    headers: { ...authHeaders(), "Content-Type": "application/octet-stream", ...headers },
  });
  if (!res.ok) await fail(res);
  return res.json();
}

// ---------------- vault types ----------------
export interface KdfParams { alg: "argon2id"; m: number; t: number; p: number }
export interface User {
  id: number; username: string; kdf_salt: string; kdf_params: KdfParams;
  public_key: string; enc_private_key: string; created_at: string;
}
export type Role = "owner" | "editor" | "viewer";
export type Kind = "note" | "credential" | "file";
export interface ProjectRow {
  id: number; enc_name: string; role: Role; wrapped_key: string; owner: string;
  members: number; resources: number; created_at: string; updated_at: string;
}
export interface MemberRow { user_id: number; username: string; role: Role; public_key: string; created_at: string }
export interface ResourceRow {
  id: number; project_id: number; kind: Kind; enc_meta: string; content_size: number; version: number;
  updated_by: string | null; created_at: string; updated_at: string;
}
export interface RegisterBody {
  username: string; auth_key: string; kdf_salt: string; kdf_params: KdfParams; public_key: string; enc_private_key: string;
}

export const api = {
  authConfig: () => req<{ signup: boolean; has_users: boolean }>("GET", "/api/auth/config"),
  prelogin: (username: string) => req<{ kdf_salt: string; kdf_params: KdfParams }>("POST", "/api/auth/prelogin", { username }),
  register: (b: RegisterBody) => req<{ token: string; user: User }>("POST", "/api/auth/register", b),
  login: (username: string, auth_key: string) => req<{ token: string; user: User }>("POST", "/api/auth/login", { username, auth_key }),
  logout: () => req<void>("POST", "/api/auth/logout"),
  me: () => req<User>("GET", "/api/auth/me"),
  changePassword: (b: { auth_key: string; new_auth_key: string; new_kdf_salt: string; new_kdf_params: KdfParams; new_enc_private_key: string }) =>
    req<{ token: string; user: User }>("POST", "/api/auth/password", b),
  lookupUser: (username: string) => req<{ id: number; username: string; public_key: string }>("GET", `/api/users/${encodeURIComponent(username)}`),

  listProjects: () => req<ProjectRow[]>("GET", "/api/projects"),
  createProject: (enc_name: string, wrapped_key: string) => req<ProjectRow>("POST", "/api/projects", { enc_name, wrapped_key }),
  renameProject: (id: number, enc_name: string) => req<ProjectRow>("PATCH", `/api/projects/${id}`, { enc_name }),
  deleteProject: (id: number) => req<void>("DELETE", `/api/projects/${id}`),
  listMembers: (id: number) => req<MemberRow[]>("GET", `/api/projects/${id}/members`),
  addMember: (id: number, username: string, role: Role, wrapped_key: string) =>
    req<MemberRow>("POST", `/api/projects/${id}/members`, { username, role, wrapped_key }),
  setRole: (id: number, uid: number, role: Role) => req<MemberRow>("PATCH", `/api/projects/${id}/members/${uid}`, { role }),
  removeMember: (id: number, uid: number) => req<void>("DELETE", `/api/projects/${id}/members/${uid}`),

  listResources: (pid: number) => req<ResourceRow[]>("GET", `/api/projects/${pid}/resources`),
  createResource: (pid: number, kind: Kind, enc_meta: string) => req<ResourceRow>("POST", `/api/projects/${pid}/resources`, { kind, enc_meta }),
  getResource: (id: number) => req<ResourceRow>("GET", `/api/resources/${id}`),
  updateResourceMeta: (id: number, enc_meta: string, version: number) =>
    req<ResourceRow>("PATCH", `/api/resources/${id}`, { enc_meta, version }),
  getContent: (id: number) => getBytes(`/api/resources/${id}/content`),
  putContent: (id: number, data: Uint8Array, version: number, enc_meta?: string) =>
    putBytes<ResourceRow>(`/api/resources/${id}/content`, data, { "X-Version": String(version), ...(enc_meta ? { "X-Meta": enc_meta } : {}) }),
  deleteResource: (id: number) => req<void>("DELETE", `/api/resources/${id}`),

  sanitize: (text: string) => req<{ sanitized: string; total: number }>("POST", "/api/sanitize", { text, template: "raw" }),
  templates: () => req<TemplateInfo[]>("GET", "/api/templates"),
  restore: (text: string, mapping: MappingItem[]) =>
    req<{ text: string; replaced: number }>("POST", "/api/restore", { text, mapping }),

  listConversations: () => req<Conversation[]>("GET", "/api/conversations"),
  getConversation: (id: number) => req<ConversationDetail>("GET", `/api/conversations/${id}`),
  createConversation: () => req<Conversation>("POST", "/api/conversations", {}),
  renameConversation: (id: number, title: string) =>
    req<Conversation>("PATCH", `/api/conversations/${id}`, { title }),
  deleteConversation: (id: number) => req<void>("DELETE", `/api/conversations/${id}`),
  deleteAllConversations: () => req<{ deleted: number }>("DELETE", "/api/conversations"),
  sendMessage: (convId: number, text: string, template: Template, options: Options, known_mapping: MappingItem[]) =>
    req<Message>("POST", `/api/conversations/${convId}/messages`, { text, template, options, known_mapping }),
  deleteMessage: (convId: number, msgId: number) =>
    req<void>("DELETE", `/api/conversations/${convId}/messages/${msgId}`),

  listRules: () => req<Rule[]>("GET", "/api/rules"),
  createRule: (r: Pick<Rule, "kind" | "value" | "label" | "enabled">) => req<Rule>("POST", "/api/rules", r),
  updateRule: (id: number, r: Partial<Pick<Rule, "kind" | "value" | "label" | "enabled">>) =>
    req<Rule>("PATCH", `/api/rules/${id}`, r),
  deleteRule: (id: number) => req<void>("DELETE", `/api/rules/${id}`),
};
