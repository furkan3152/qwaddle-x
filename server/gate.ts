/** Who may have a Genesis mint paid for: a person, and each name once. */
import { keccak256, toHex } from "viem";

/** Asks Cloudflare Turnstile whether a browser with a person behind it made this token. Each token works once. */
export async function isHuman(secret: string, token: unknown, ask: typeof fetch = fetch): Promise<boolean> {
  if (typeof token !== "string" || !token || token.length > 2048) return false;
  const r = await ask("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: new URLSearchParams({ secret, response: token }), signal: AbortSignal.timeout(8_000) }).catch(() => null);
  if (!r?.ok) throw new Error("The robot check is not answering right now. Try again in a minute.");
  return ((await r.json()) as { success?: boolean }).success === true;
}

export interface Once {
  /** Takes the name's only place. False when it is already gone. */
  take(name: string): Promise<boolean>;
  /** Gives it back, for a mint that was never sent. */
  free(name: string): Promise<void>;
  has(name: string): Promise<boolean>;
}

const BUSY = "Our list of minters is not answering right now. Try again in a minute.";

/**
 * Remembers names across restarts in Postgres, over Neon's HTTP door. Only a keyed hash of a name is
 * kept. Without a database (on a local chain) the memory of this process has to do.
 */
export function once(url: string | undefined, secret: string, ask: typeof fetch = fetch): Once {
  const key = (name: string) => keccak256(toHex(`minted ${secret} ${name}`));
  if (!url) {
    const seen = new Set<string>();
    return { take: async (n) => !seen.has(n) && !!seen.add(n), free: async (n) => void seen.delete(n), has: async (n) => seen.has(n) };
  }
  const sql = async (query: string, params: string[] = []): Promise<unknown[]> => {
    const r = await ask(`https://${new URL(url).hostname}/sql`, { method: "POST", headers: { "Neon-Connection-String": url, "content-type": "application/json" }, body: JSON.stringify({ query, params }), signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (!r?.ok) throw new Error(BUSY);
    return ((await r.json()) as { rows: unknown[] }).rows;
  };
  let table: Promise<unknown> | null = null;
  const ready = () => (table ??= sql("create table if not exists minted (name text primary key, at timestamptz not null default now())").catch((e) => { table = null; throw e; }));
  return {
    take: async (n) => (await ready(), (await sql("insert into minted (name) values ($1) on conflict do nothing returning name", [key(n)])).length === 1),
    free: async (n) => void (await sql("delete from minted where name = $1", [key(n)])),
    has: async (n) => (await ready(), (await sql("select 1 from minted where name = $1", [key(n)])).length === 1),
  };
}
