import { useEffect, useState, type FormEvent } from "react";
import { api, setToken, type User } from "../api/client";
import { ICheck, ILock } from "../components/Icons";
import { DEFAULT_KDF, deriveKeys, fingerprint, rand, rewrapIdentity, strength, toB64 } from "../lib/crypto";
import type { Vault } from "../lib/vault";
import { StrengthMeter } from "./AuthView";
import { kindInfo } from "../components/kinds";
import Section from "../components/Section";
import { EXAMPLES } from "../lib/samples";

export type SettingsFocus = "account" | "hidden" | "privacy" | undefined;

const AUTOLOCK = [5, 15, 30, 60, 0];

function Account({ vault, onUser, notify }: { vault: Vault; onUser: (u: User) => void; notify: (m: string, err?: boolean) => void }) {
  const [fp, setFp] = useState("…");
  const [cur, setCur] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { fingerprint(vault.user.public_key).then(setFp); }, [vault.user.public_key]);

  const change = async (e: FormEvent) => {
    e.preventDefault();
    if (pw.length < 10 || strength(pw) < 2) return notify("Choose a stronger new password", true);
    if (pw !== pw2) return notify("New passwords don't match", true);
    setBusy(true);
    try {
      const u = vault.user;
      const old = await deriveKeys(cur, u.kdf_salt, u.kdf_params);
      const salt = toB64(rand(16));
      const next = await deriveKeys(pw, salt, DEFAULT_KDF);
      let encPriv: string;
      try { encPriv = await rewrapIdentity(old.masterKey, next.masterKey, u.enc_private_key); }
      catch { throw new Error("Current password is wrong"); }
      const r = await api.changePassword({ auth_key: old.authKey, new_auth_key: next.authKey, new_kdf_salt: salt,
        new_kdf_params: DEFAULT_KDF, new_enc_private_key: encPriv });
      setToken(r.token);
      onUser(r.user);
      setCur(""); setPw(""); setPw2("");
      notify("Password changed. Other devices were signed out.");
    } catch (e) { notify((e as Error).message, true); }
    finally { setBusy(false); }
  };

  return (
    <div className="inner">
      <div className="kv"><span>Username</span><b>{vault.user.username}</b></div>
      <div className="kv"><span>Key fingerprint</span><code className="fp">{fp}</code></div>
      <p className="muted small" style={{ margin: 0 }}>When someone shares a project with you, they see this fingerprint. Compare it with them (in person or on a call) so you know the share went to you.</p>
      <form className="pw-form" onSubmit={change}>
        <b>Change password</b>
        <input className="input" type="password" placeholder="Current password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} />
        <input className="input" type="password" placeholder="New password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
        {pw && <StrengthMeter pw={pw} />}
        <input className="input" type="password" placeholder="Confirm new password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
        <button className="btn btn-blue" disabled={!cur || !pw || busy}>{busy ? "Re-encrypting…" : "Change password"}</button>
      </form>
    </div>
  );
}

/** Reference info moved off the home screen: what gets hidden + privacy guarantees. */
export default function SettingsView({ focus, vault, onUser, autolock, setAutolock, onLock, notify }: {
  focus?: SettingsFocus; vault: Vault; onUser: (u: User) => void; autolock: number; setAutolock: (m: number) => void;
  onLock: () => void; notify: (m: string, err?: boolean) => void;
}) {
  useEffect(() => {
    if (focus) document.getElementById(`settings-${focus}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focus]);

  return (
    <>
      <div id="settings-account">
        <Section n={1} title="Account" desc="Your identity key and password.">
          <Account vault={vault} onUser={onUser} notify={notify} />
        </Section>
      </div>

      <Section n={2} title="Security" desc="Keys are wiped from memory when the vault locks.">
        <div className="inner">
          <div className="kv"><span>Auto-lock after inactivity</span>
            <select className="select" value={autolock} onChange={(e) => setAutolock(+e.target.value)}>
              {AUTOLOCK.map((m) => <option key={m} value={m}>{m ? `${m} minutes` : "Never"}</option>)}
            </select>
          </div>
          <button className="btn btn-soft" style={{ alignSelf: "flex-start" }} onClick={onLock}><ILock size={14} />Lock now</button>
          <div className="tasks" style={{ maxWidth: "none" }}>
            {[
              ["Password → Argon2id (64 MiB, 3 passes)", "in browser"],
              ["Project data → AES-256-GCM", "random key per project"],
              ["Sharing → ECDH P-256 + HKDF key wrap", "per member"],
              ["Server stores", "ciphertext only"],
              ["Lost password", "no recovery, by design"],
            ].map(([a, b]) => (
              <div className="task" key={a}><span className="tick"><ICheck size={14} /></span><b>{a}</b><span className="meta">{b}</span></div>
            ))}
          </div>
        </div>
      </Section>

      <div id="settings-hidden">
        <Section n={3} title="What gets hidden" desc="Pattern-based detection that runs fully offline.">
          <div className="inner">
            <div className="table-wrap">
              <table>
                <thead><tr><th style={{ width: 34 }} /><th>You paste</th><th>AI sees</th><th>Type</th></tr></thead>
                <tbody>
                  {EXAMPLES.map((e, i) => {
                    const k = e.type === "KEPT" ? { tone: "t-gray", label: "Not secret" } : kindInfo(e.type);
                    return (
                      <tr key={i}>
                        <td className="num">{i + 1}</td>
                        <td className="val">{e.input}</td>
                        <td className="val">{e.type === "KEPT" ? <span className="muted">{e.output}</span> : <span className="ph">{e.output}</span>}</td>
                        <td><span className={`tag ${k.tone}`}>{k.label}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="table-foot"><span>{EXAMPLES.length} examples</span><span>+ tokens for GitHub, GitLab, Slack, Stripe, OpenAI, Vault…</span></div>
            </div>
          </div>
        </Section>
      </div>

      <div id="settings-privacy">
        <Section n={4} title="Sanitizer privacy" desc="What the Prompt Sanitizer keeps.">
          <div className="tasks">
            {[
              ["Raw input stays in this tab", "never stored"],
              ["Real values ↔ placeholders", "memory only"],
              ["Sanitized prompts + rules", "SQLite volume, per user"],
              ["Bound to 127.0.0.1", "no outbound calls"],
            ].map(([a, b]) => (
              <div className="task" key={a}><span className="tick"><ICheck size={14} /></span><b>{a}</b><span className="meta">{b}</span></div>
            ))}
          </div>
        </Section>
      </div>
    </>
  );
}
