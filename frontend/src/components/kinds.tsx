import type { ReactElement } from "react";
import { IGlobe, IKey, ILock, IMail, ITerminal, IUser } from "./Icons";

const LABELS: Record<string, string> = {
  IP: "IP", IPV6: "IPv6", MAC: "MAC", JWT: "JWT", AWS_ACCESS_KEY: "AWS key", AWS_ACCOUNT: "AWS account",
  GITHUB_TOKEN: "GitHub token", GITLAB_TOKEN: "GitLab token", OPENAI_KEY: "OpenAI key", ANTHROPIC_KEY: "Anthropic key",
  GOOGLE_API_KEY: "Google API key", NPM_TOKEN: "npm token", DO_TOKEN: "DigitalOcean token", AUTH_TOKEN: "Auth token",
  PRIVATE_KEY: "Private key", CLOUD_ID: "Cloud ID", CLOUD_RES: "Cloud resource", CLOUD_PROJECT: "Cloud project",
  BUCKET: "Bucket", NODE: "Node", DB: "Database", CARD: "Card number", CERTIFICATE: "Certificate", SSH_KEY: "SSH key",
  ANSIBLE_VAULT: "Ansible vault", PASSWORD_HASH: "Password hash", DSN_KEY: "DSN key", HF_TOKEN: "Hugging Face token",
  AZURE_SAS: "Azure SAS", TEAMS_WEBHOOK: "Teams webhook", CLUSTER: "Cluster", NAMESPACE: "Namespace", RESOURCE: "K8s resource", PATH: "Project path", EMAIL: "Email", HOST: "Host", NAME: "Name", SECRET: "Secret", PASSWORD: "Password", USER: "Username",
};

/** Visual identity for each finding type. */
export function kindInfo(type: string): { tone: string; icon: ReactElement; label: string } {
  const label = LABELS[type] ?? type.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
  if (["IP", "IPV6", "MAC"].includes(type)) return { tone: "t-blue", icon: <ITerminal size={14} />, label };
  if (["CLUSTER", "NAMESPACE", "RESOURCE", "NODE", "CLOUD_RES", "CLOUD_PROJECT", "BUCKET", "DB"].includes(type)) return { tone: "t-green", icon: <ITerminal size={14} />, label };
  if (type === "PATH") return { tone: "t-cyan", icon: <IGlobe size={14} />, label };
  if (type === "HOST") return { tone: "t-cyan", icon: <IGlobe size={14} />, label };
  if (type === "EMAIL") return { tone: "t-violet", icon: <IMail size={14} />, label };
  if (type === "NAME" || type === "USER") return { tone: "t-violet", icon: <IUser size={14} />, label };
  if (type === "PRIVATE_KEY") return { tone: "t-red", icon: <ILock size={14} />, label };
  if (type === "CERTIFICATE" || type === "SSH_KEY" || type === "ANSIBLE_VAULT") return { tone: "t-red", icon: <ILock size={14} />, label };
  if (type === "AWS_ACCOUNT" || type === "CLOUD_ID" || type === "CARD") return { tone: "t-yellow", icon: <IKey size={14} />, label };
  return { tone: "t-orange", icon: <IKey size={14} />, label };
}

/** Best-effort type of a placeholder or partial mask (for icons in the replacement list). */
export function typeOfPlaceholder(ph: string, original?: string): string {
  const m = ph.match(/^\[([A-Z0-9_]+)_\d+\]$/);
  if (m) return m[1];
  if (/^\d+\.x+\.x+\.\d+$/.test(ph)) return "IP";
  if (ph.includes("@")) return "EMAIL";
  if (/^do-|^gke_/.test(original ?? ph)) return "CLUSTER";
  if (/^ip-\d/.test(original ?? ph) || /^gke-|^aks-/.test(original ?? ph)) return "NODE";
  if (/^(?:i|vpc|subnet|sg|ami|vol|eni|igw|nat|rtb|snap)-[0-9a-f]/.test(original ?? ph)) return "CLOUD_ID";
  if (/^\d{4} x{4} x{4} \d{4}$/.test(ph)) return "CARD";
  if (ph.includes(".")) return "HOST";
  return "PATH";
}
