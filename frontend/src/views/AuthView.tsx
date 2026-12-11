import { useEffect, useState, type FormEvent } from "react";
import { api, setToken, type User } from "../api/client";
import { ILock, IShield } from "../components/Icons";
import Logo from "../components/Logo";
import Seg from "../components/Seg";
import { DEFAULT_KDF, deriveKeys, newIdentity, openIdentity, rand, strength, toB64 } from "../lib/crypto";
import type { Vault } from "../lib/vault";

const LABELS = ["Too short", "Weak", "Fair", "Good", "Strong"];

export function StrengthMeter({ pw }: { pw: string }) {
  const s = pw.length < 10 ? Math.min(strength(pw), 1) : strength(pw);
  return (
    <div className="pw-meter" data-s={s}>
      <span className="bars">{[1, 2, 3, 4].map((i) => <i key={i} className={i <= s ? "on" : ""} />)}</span>
      <span>{pw ? LABELS[s] : "At least 10 characters"}</span>
    </div>
  );
}

/** Sign in / create account / unlock. All key derivation happens here, in the browser. */
export default function AuthView({ lockedUser, onUnlock, onSignOut }: {
  lockedUser: User | null; onUnlock: (v: Vault) => void; onSignOut: () => void;
}) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [signupOpen, setSignupOpen] = useState(true);
  const [username, setUsername] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (lockedUser) return;
    api.authConfig().then((c) => { setSignupOpen(c.signup); if (!c.has_users) setMode("signup"); }).catch(() => {});
  }, [lockedUser]);

  const run = async (fn: () => Promise<void>) => {
    setErr(null);
    try { await fn(); } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  };

  const unlock = (e: FormEvent) => {
    e.preventDefault();
    if (!lockedUser) return;
    run(async () => {
      setBusy("Deriving key…");
      const { masterKey } = await deriveKeys(pw, lockedUser.kdf_salt, lockedUser.kdf_params);
      let privateKey: CryptoKey;
      try { privateKey = await openIdentity(masterKey, lockedUser.enc_private_key); }
      catch { throw new Error("Wrong password"); }
      onUnlock({ user: lockedUser, privateKey, keys: new Map() });
    });
  };

  const login = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      setBusy("Deriving key…");
      const u = username.trim().toLowerCase();
      const pre = await api.prelogin(u);
      const { masterKey, authKey } = await deriveKeys(pw, pre.kdf_salt, pre.kdf_params);
      setBusy("Signing in…");
      const { token, user } = await api.login(u, authKey);
      setToken(token);
      const privateKey = await openIdentity(masterKey, user.enc_private_key);
      onUnlock({ user, privateKey, keys: new Map() });
    });
  };

  const signup = (e: FormEvent) => {
    e.preventDefault();
    const u = username.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(u)) return setErr("Username: 3–32 characters, letters, digits, . _ -");
    if (pw.length < 10 || strength(pw) < 2) return setErr("Choose a stronger password (10+ characters, mix it up).");
    if (pw !== pw2) return setErr("Passwords don't match");
    if (!ack) return setErr("Please confirm you understand there is no password reset.");
    run(async () => {
      setBusy("Generating keys…");
      const salt = toB64(rand(16));
      const { masterKey, authKey } = await deriveKeys(pw, salt, DEFAULT_KDF);
      const id = await newIdentity(masterKey);
      const { token, user } = await api.register({
        username: u, auth_key: authKey, kdf_salt: salt, kdf_params: DEFAULT_KDF,
        public_key: id.publicKey, enc_private_key: id.encPrivateKey,
      });
      setToken(token);
      onUnlock({ user, privateKey: await openIdentity(masterKey, user.enc_private_key), keys: new Map() });
    });
  };

  return (
    <div className="auth">
      <div className="auth-card">
        <div className="auth-brand">
          <div className="mark"><Logo size={52} /></div>
          <div>
            <h1>Credential Vault</h1>
            <p className="muted">Encrypted notes, credentials & files, shared with your team.</p>
          </div>
        </div>

        {lockedUser ? (
          <form className="auth-form" onSubmit={unlock}>
            <div className="locked-as"><ILock size={14} /> Vault locked for <b>{lockedUser.username}</b></div>
            <label>Password<input className="input" type="password" autoFocus autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
            {err && <div className="form-err">{err}</div>}
            <button className="btn btn-blue btn-wide" disabled={!pw || !!busy}>{busy ?? "Unlock"}</button>
            <button type="button" className="link-btn center" onClick={onSignOut}>Sign out instead</button>
          </form>
        ) : (
          <>
            {signupOpen && (
              <Seg className="seg-block" value={mode} onChange={(m) => { setMode(m); setErr(null); }}
                options={[{ id: "login", label: "Sign in" }, { id: "signup", label: "Create account" }]} />
            )}
            <form className="auth-form" onSubmit={mode === "login" ? login : signup}>
              <label>Username<input className="input" autoFocus autoComplete="username" value={username}
                onChange={(e) => setUsername(e.target.value)} spellCheck={false} /></label>
              <label>Password<input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)}
                autoComplete={mode === "login" ? "current-password" : "new-password"} /></label>
              {mode === "signup" && (
                <>
                  <StrengthMeter pw={pw} />
                  <label>Confirm password<input className="input" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></label>
                  <label className="ack"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                    <span>I understand <b>nobody can reset this password</b>, not even the server admin. If I forget it, my data can't be recovered.</span></label>
                </>
              )}
              {err && <div className="form-err">{err}</div>}
              <button className="btn btn-blue btn-wide" disabled={!username || !pw || !!busy}>
                {busy ?? (mode === "login" ? "Sign in" : "Create account")}
              </button>
            </form>
          </>
        )}

        <div className="auth-foot"><IShield size={14} />
          Zero-knowledge: your password and data are encrypted in this browser (Argon2id + AES-256-GCM). The server only stores ciphertext.
        </div>
      </div>
    </div>
  );
}
