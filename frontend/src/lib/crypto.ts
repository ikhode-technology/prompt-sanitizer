/**
 * End-to-end encryption, all in the browser (WebCrypto + Argon2id via WASM).
 *
 *   password ──Argon2id(64 MiB, t=3)──► 64 bytes ─┬─ master key (AES-256-GCM, never leaves the tab)
 *                                                 └─ auth key   (sent to server, which scrypt-hashes it)
 *   master key ──encrypts──► your ECDH P-256 private key
 *   project key (random AES-256) ──ECIES-wrapped──► once per member, with their public key
 *   project key ──encrypts──► project name, every title, note, credential and file
 *
 * The server stores only ciphertext. Without your password nobody (including whoever runs
 * the server or steals the database) can read anything.
 */
import { argon2id } from "hash-wasm";

export type Bytes = Uint8Array<ArrayBuffer>;
const te = new TextEncoder();
const td = new TextDecoder();
const subtle = () => {
  if (!globalThis.crypto?.subtle) throw new Error("Encryption needs a secure page: open the vault via http://localhost or https://");
  return crypto.subtle;
};

export const rand = (n: number) => crypto.getRandomValues(new Uint8Array(n));
export function toB64(b: ArrayBuffer | Uint8Array): string {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}
export const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export interface KdfParams { alg: "argon2id"; m: number; t: number; p: number }
export const DEFAULT_KDF: KdfParams = { alg: "argon2id", m: 65536, t: 3, p: 1 };

/** Password → (master key, auth key). ~0.5–1.5 s on purpose: that's what makes guessing expensive. */
export async function deriveKeys(password: string, saltB64: string, kdf: KdfParams) {
  const out = (await argon2id({
    password: password.normalize("NFKC"), salt: fromB64(saltB64), parallelism: kdf.p, iterations: kdf.t,
    memorySize: kdf.m, hashLength: 64, outputType: "binary",
  })) as Bytes;
  const masterKey = await subtle().importKey("raw", out.slice(0, 32), "AES-GCM", false, ["encrypt", "decrypt"]);
  const authKey = toB64(out.slice(32));
  out.fill(0);
  return { masterKey, authKey };
}

// ---------- AES-256-GCM envelope: [0x01][12-byte IV][ciphertext+tag] ----------
export async function seal(key: CryptoKey, data: Bytes): Promise<Bytes> {
  const iv = rand(12);
  const ct = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv }, key, data));
  const out = new Uint8Array(13 + ct.length);
  out[0] = 1; out.set(iv, 1); out.set(ct, 13);
  return out;
}
export async function open(key: CryptoKey, blob: Bytes): Promise<Bytes> {
  if (blob[0] !== 1) throw new Error("Unknown ciphertext format");
  return new Uint8Array(await subtle().decrypt({ name: "AES-GCM", iv: blob.subarray(1, 13) }, key, blob.subarray(13)));
}
export const sealText = async (k: CryptoKey, s: string) => toB64(await seal(k, te.encode(s)));
export const openText = async (k: CryptoKey, b64: string) => td.decode(await open(k, fromB64(b64)));
export const sealJSON = (k: CryptoKey, v: unknown) => sealText(k, JSON.stringify(v));
export const openJSON = async <T,>(k: CryptoKey, b64: string): Promise<T> => JSON.parse(await openText(k, b64));
export const encodeText = (s: string) => te.encode(s);
export const decodeText = (b: Bytes) => td.decode(b);

// ---------- identity: ECDH P-256 key pair ----------
const EC = { name: "ECDH", namedCurve: "P-256" } as const;

export async function newIdentity(masterKey: CryptoKey) {
  const kp = await subtle().generateKey(EC, true, ["deriveBits"]);
  const publicKey = toB64(await subtle().exportKey("spki", kp.publicKey));
  const pkcs8 = new Uint8Array(await subtle().exportKey("pkcs8", kp.privateKey));
  const encPrivateKey = toB64(await seal(masterKey, pkcs8));
  pkcs8.fill(0);
  return { publicKey, encPrivateKey };
}

/** Decrypt your private key. Throws if the password was wrong (GCM tag check fails). */
export async function openIdentity(masterKey: CryptoKey, encPrivateKey: string): Promise<CryptoKey> {
  const pkcs8 = await open(masterKey, fromB64(encPrivateKey));
  try { return await subtle().importKey("pkcs8", pkcs8, EC, false, ["deriveBits"]); }
  finally { pkcs8.fill(0); }
}

/** Password change: same private key, re-encrypted under the new master key. */
export async function rewrapIdentity(oldKey: CryptoKey, newKey: CryptoKey, encPrivateKey: string) {
  const pkcs8 = await open(oldKey, fromB64(encPrivateKey));
  try { return toB64(await seal(newKey, pkcs8)); } finally { pkcs8.fill(0); }
}

// ---------- project keys, wrapped per member (ECIES: ephemeral ECDH + HKDF + AES-GCM) ----------
// Protocol label baked into every wrapped key: never change it, or existing shares stop opening.
const WRAP_INFO = te.encode("credential-vault/wrap/v1");

async function kek(shared: ArrayBuffer, epk: Bytes) {
  const base = await subtle().importKey("raw", shared, "HKDF", false, ["deriveKey"]);
  return subtle().deriveKey({ name: "HKDF", hash: "SHA-256", salt: epk, info: WRAP_INFO }, base,
    { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function newProjectKey(): Promise<CryptoKey> {
  return subtle().generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
}

export async function wrapProjectKey(projectKey: CryptoKey, recipientPublicKeyB64: string): Promise<string> {
  const recipient = await subtle().importKey("spki", fromB64(recipientPublicKeyB64), EC, false, []);
  const eph = await subtle().generateKey(EC, true, ["deriveBits"]);
  const shared = await subtle().deriveBits({ name: "ECDH", public: recipient }, eph.privateKey, 256);
  const epk = new Uint8Array(await subtle().exportKey("raw", eph.publicKey));
  const raw = new Uint8Array(await subtle().exportKey("raw", projectKey));
  try {
    const ct = await seal(await kek(shared, epk), raw);
    return JSON.stringify({ v: 1, epk: toB64(epk), ct: toB64(ct) });
  } finally { raw.fill(0); }
}

export async function unwrapProjectKey(wrapped: string, privateKey: CryptoKey): Promise<CryptoKey> {
  const { epk, ct } = JSON.parse(wrapped) as { epk: string; ct: string };
  const epkBytes = fromB64(epk);
  const ephPub = await subtle().importKey("raw", epkBytes, EC, false, []);
  const shared = await subtle().deriveBits({ name: "ECDH", public: ephPub }, privateKey, 256);
  const raw = await open(await kek(shared, epkBytes), fromB64(ct));
  try { return await subtle().importKey("raw", raw, "AES-GCM", true, ["encrypt", "decrypt"]); }
  finally { raw.fill(0); }
}

/** Short, human-comparable fingerprint of a public key (compare out-of-band before sharing). */
export async function fingerprint(publicKeyB64: string): Promise<string> {
  const h = new Uint8Array(await subtle().digest("SHA-256", fromB64(publicKeyB64)));
  const hex = [...h.subarray(0, 10)].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  return hex.match(/.{4}/g)!.join(" ");
}

/** Strong random password for the credential generator. */
export function generatePassword(len = 24): string {
  const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789", "!@#$%^&*-_=+?"];
  const all = sets.join("");
  const pick = (s: string) => {
    const lim = 256 - (256 % s.length);
    for (;;) { const b = rand(1)[0]; if (b < lim) return s[b % s.length]; }   // no modulo bias
  };
  const chars = [...sets.map(pick), ...Array.from({ length: len - sets.length }, () => pick(all))];
  for (let i = chars.length - 1; i > 0; i--) {   // Fisher–Yates with unbiased index
    let j: number;
    const lim = 256 - (256 % (i + 1));
    do { j = rand(1)[0]; } while (j >= lim);
    j %= i + 1;
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

/** Rough password strength 0–4 (length + variety + common patterns). */
export function strength(pw: string): number {
  if (!pw) return 0;
  let pool = 0;
  if (/[a-z]/.test(pw)) pool += 26;
  if (/[A-Z]/.test(pw)) pool += 26;
  if (/\d/.test(pw)) pool += 10;
  if (/[^A-Za-z0-9]/.test(pw)) pool += 33;
  let bits = pw.length * Math.log2(Math.max(pool, 1));
  if (/(.)\1{2,}/.test(pw) || /^(password|qwerty|123456|letmein|admin)/i.test(pw)) bits -= 25;
  return bits < 40 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4;
}
