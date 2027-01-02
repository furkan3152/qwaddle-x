/** Figures a marketplace shows: floors, volumes, owners, rarity. Worked out here from what the chain says. */
import type { Address } from "viem";
import { tokenTraits, type Book } from "./books";
import { activity, listings, tokens, type Activity, type Collection, type Listing, type Token } from "./data";

/** How many of the latest events the figures look at. */
export const EVENTS = 1_500;
export async function recentActivity(): Promise<Activity[]> {
  const pages = await Promise.all([0, 500, 1_000].map((at) => activity(at, 500)));
  return pages.flat();
}

export type Range = "24h" | "7d" | "all";
const SECONDS: Record<Range, number> = { "24h": 86_400, "7d": 7 * 86_400, all: Infinity };

export interface Row {
  col: Collection;
  floor: bigint | null;
  listed: number;
  owners: number;
  volume: bigint;
  sales: number;
  mints: number;
  /** Sales and mints of each of the last seven days, oldest first. */
  week: number[];
}
export interface Market {
  cols: Collection[];
  live: Listing[];
  acts: Activity[];
  owners: Map<string, number>;
}
const key = (a: Address) => a.toLowerCase();

/** Everything a table of collections needs, read together, for the `most` busiest ones. */
export async function market(cols: Collection[], most = 12): Promise<Market> {
  const [live, acts] = await Promise.all([listings(200), recentActivity()]);
  const busy = new Map<string, number>();
  for (const a of acts) busy.set(key(a.collection), (busy.get(key(a.collection)) ?? 0) + 1);
  const top = [...cols].sort((a, b) => Number(b.isGenesis) - Number(a.isGenesis) || (busy.get(key(b.address)) ?? 0) - (busy.get(key(a.address)) ?? 0)).slice(0, most);
  const owners = new Map(await Promise.all(top.map(async (c) => [key(c.address), new Set((await tokens(c)).map((t) => key(t.owner))).size] as const)));
  return { cols: top, live, acts, owners };
}

export function rows({ cols, live, acts, owners }: Market, range: Range, by: "trending" | "volume"): Row[] {
  const now = Date.now() / 1000;
  const table = cols.map((col): Row => {
    const mine = acts.filter((a) => key(a.collection) === key(col.address));
    const then = mine.filter((a) => now - a.time < SECONDS[range]);
    const sold = then.filter((a) => a.kind === "sale");
    const open = live.filter((l) => key(l.collection) === key(col.address));
    const week = Array<number>(7).fill(0);
    for (const a of mine) {
      const ago = Math.max(0, Math.floor((now - a.time) / 86_400)); // a visitor's clock can be behind the chain
      if (ago < 7 && (a.kind === "sale" || a.kind === "mint")) week[6 - ago]!++;
    }
    return {
      col, listed: open.length, floor: floorOf(open), owners: owners.get(key(col.address)) ?? 0, week,
      volume: sold.reduce((s, a) => s + a.price, 0n), sales: sold.length, mints: then.filter((a) => a.kind === "mint").length,
    };
  });
  const score = (r: Row) => (by === "volume" ? Number(r.volume) : r.sales * 3 + r.mints);
  return table.sort((a, b) => score(b) - score(a) || b.col.totalMinted - a.col.totalMinted);
}

export const floorOf = (live: Listing[]): bigint | null => live.reduce<bigint | null>((m, l) => (m === null || l.price < m ? l.price : m), null);

/** What each token last sold for, as far as these events go back (newest first). */
export function lastSales(acts: Activity[]): Map<number, bigint> {
  const last = new Map<number, bigint>();
  for (const a of acts) if (a.kind === "sale" && !last.has(a.tokenId)) last.set(a.tokenId, a.price);
  return last;
}

/** Rarest first: the less likely a token's traits are together, the better its rank. Equal tokens share one. */
export function ranks(book: Book, all: Token[]): Map<number, number> {
  const scored = all.filter((t) => t.seed).map((t) => ({ id: t.id, score: tokenTraits(book, t).reduce((s, x) => s - Math.log(Math.max(x.percent ?? 100, 1e-6) / 100), 0) })).sort((a, b) => b.score - a.score);
  const out = new Map<number, number>();
  if (!scored.length || !scored[0]!.score) return out; // nothing tells them apart
  let rank = 0;
  scored.forEach((t, i) => {
    if (!i || scored[i - 1]!.score - t.score > 1e-9) rank = i + 1;
    out.set(t.id, rank);
  });
  return out;
}
