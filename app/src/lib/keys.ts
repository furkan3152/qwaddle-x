/**
 * Opening a Nest from this browser.
 *
 * With a passkey (fingerprint, face or device PIN) the main secret is the passkey's own PRF
 * output: nothing is stored, and the same passkey opens the Nest on another device. The
 * recovery key's public half travels in the passkey's user handle, so the Nest's address can
 * be worked out again anywhere. A key made by a recovery belongs to a Nest whose address came from
 * the lost key, so that passkey carries the address as well.
 *
 * Where passkeys cannot do that, a password encrypts a random secret kept in this browser.
 */
import type { Hex } from "viem";
import { toBytes, toHex } from "viem";

// ---------------------------------------------------------------- worker

let worker: Worker | null = null;
let seq = 0;
const waiting = new Map<number, { yes: (v: any) => void; no: (e: Error) => void }>();
function ask<T>(m: Record<string, unknown>): Promise<T> {
  if (!worker) {
    worker = new Worker(new URL("./keys.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e) => {
      const w = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if (e.data.error) w?.no(new Error(e.data.error));
      else w?.yes(e.data.ok);
    };
  }
  const id = ++seq;
  return new Promise((yes, no) => {
    waiting.set(id, { yes, no });
    worker!.postMessage({ id, ...m });
  });
}

export const unlockWith = (secret: Uint8Array) => ask<{ id: Hex; publicKey: Hex }>({ do: "unlock", secret });
export const lock = () => ask<null>({ do: "lock" });
export const sign = (digest: Hex) => ask<{ sig: Hex; ms: number }>({ do: "sign", digest });
export const mainIdOf = (secret: Uint8Array) => ask<Hex>({ do: "mainId", secret });
export const recoveryIdOf = (secret: Uint8Array) => ask<Hex>({ do: "recoveryId", secret });
export const signRecoveryWith = (secret: Uint8Array, digest: Hex) => ask<{ id: Hex; sig: Hex }>({ do: "signRecovery", secret, digest });

// --------------------------------------------------------- recovery code

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford: no I, L, O, U
/** 160 random bits as eight groups of four. */
export function newRecoveryCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  let bits = 0n;
  for (const b of bytes) bits = (bits << 8n) | BigInt(b);
  let s = "";
  for (let i = 0; i < 32; i++) s = ALPHABET[Number((bits >> BigInt(i * 5)) & 31n)] + s;
  return s.match(/.{4}/g)!.join("-");
}

export function recoverySecret(code: string): Uint8Array {
  const clean = code.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/[IL]/g, "1").replace(/O/g, "0");
  if (clean.length !== 32 || [...clean].some((c) => !ALPHABET.includes(c))) throw new Error("A recovery code has 32 letters and digits");
  let bits = 0n;
  for (const c of clean) bits = (bits << 5n) | BigInt(ALPHABET.indexOf(c));
  return toBytes(bits, { size: 20 });
}

// --------------------------------------------------------------- storage

/** What this browser remembers. Nothing in it can move anything without the passkey or password. */
export interface SavedNest {
  nest: Hex;
  /** Keys the address was made from (they never change), and the current main key. */
  firstMain: Hex;
  firstRecovery: Hex;
  main: Hex;
  how: "passkey" | "password";
  credential?: Hex;
  box?: { salt: Hex; iv: Hex; data: Hex };
}
const slot = (chainId: number) => `qwaddle:nest:${chainId}`;
export function loadSaved(chainId: number): SavedNest | null {
  try {
    return JSON.parse(localStorage.getItem(slot(chainId)) ?? "null");
  } catch {
    return null;
  }
}
export const save = (chainId: number, s: SavedNest) => localStorage.setItem(slot(chainId), JSON.stringify(s));
export const forget = (chainId: number) => localStorage.removeItem(slot(chainId));

// --------------------------------------------------------------- passkey

const PRF_INPUT = new TextEncoder().encode("qwaddle nest main key v1");
type PrfOut = { prf?: { enabled?: boolean; results?: { first?: BufferSource } } };
const prfOf = (c: PublicKeyCredential) => {
  const r = (c.getClientExtensionResults() as PrfOut).prf?.results?.first;
  return r ? new Uint8Array(r instanceof ArrayBuffer ? r : (r as ArrayBufferView).buffer) : null;
};
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

export class NoPrf extends Error {}

export async function passkeysLikely(): Promise<boolean> {
  try {
    return !!window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

/** Makes a passkey and returns its secret. Throws NoPrf where the device cannot derive one. */
export async function createPasskey(recoveryId: Hex, label: string, nest?: Hex): Promise<{ secret: Uint8Array; credential: Hex }> {
  const made = (await navigator.credentials.create({
    publicKey: {
      challenge: random(32),
      rp: { name: "Qwaddle" },
      user: { id: toBytes(nest ? `${recoveryId}${nest.slice(2)}` : recoveryId) as BufferSource, name: label, displayName: label },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      extensions: { prf: { eval: { first: PRF_INPUT } } } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  if (!made) throw new Error("No passkey was made");
  const credential = toHex(new Uint8Array(made.rawId));
  if ((made.getClientExtensionResults() as PrfOut).prf?.enabled === false) throw new NoPrf();
  // Most devices only give the secret when the passkey is used, not when it is made.
  const secret = prfOf(made) ?? (await usePasskey(credential)).secret;
  return { secret, credential };
}

export async function usePasskey(credential?: Hex): Promise<{ secret: Uint8Array; recoveryId: Hex | null; nest: Hex | null; credential: Hex }> {
  const got = (await navigator.credentials.get({
    publicKey: {
      challenge: random(32),
      userVerification: "required",
      allowCredentials: credential ? [{ type: "public-key", id: toBytes(credential) as BufferSource }] : [],
      extensions: { prf: { eval: { first: PRF_INPUT } } } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  if (!got) throw new Error("No passkey was chosen");
  const secret = prfOf(got);
  if (!secret) throw new NoPrf();
  const handle = new Uint8Array((got.response as AuthenticatorAssertionResponse).userHandle ?? new ArrayBuffer(0));
  const ours = handle.length === 32 || handle.length === 52;
  return { secret, credential: toHex(new Uint8Array(got.rawId)), recoveryId: ours ? toHex(handle.slice(0, 32)) : null, nest: handle.length === 52 ? toHex(handle.slice(32)) : null };
}

// -------------------------------------------------------------- password

async function boxKey(password: string, salt: Uint8Array) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations: 600_000 },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
  );
}

export async function lockInBox(secret: Uint8Array, password: string): Promise<NonNullable<SavedNest["box"]>> {
  const salt = random(16);
  const iv = random(12);
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await boxKey(password, salt), secret as BufferSource);
  return { salt: toHex(salt), iv: toHex(iv), data: toHex(new Uint8Array(data)) };
}

export async function openBox(box: NonNullable<SavedNest["box"]>, password: string): Promise<Uint8Array> {
  try {
    const key = await boxKey(password, toBytes(box.salt));
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: toBytes(box.iv) as BufferSource }, key, toBytes(box.data) as BufferSource));
  } catch {
    throw new Error("Wrong password");
  }
}

export const randomSecret = () => random(32);
