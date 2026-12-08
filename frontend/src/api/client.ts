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

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const j = await res.json();
      detail = typeof j.detail === "string" ? j.detail
        : Array.isArray(j.detail) ? j.detail.map((d: { msg: string }) => d.msg).join(", ") : detail;
    } catch { /* ignore */ }
    throw new Error(detail);
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

export const api = {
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
