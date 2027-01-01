/**
 * What other people did here, worked out in the visitor's own browser from X Layer alone.
 * Our own accounts are left out; they are listed in contracts/our-accounts.json.
 */
import { heistAbi, nestFactoryAbi, nestAbi, qwaddleAbi } from "@qwaddle/nest/abi";
import type { Address } from "viem";
import ourRecord from "../../../contracts/our-accounts.json";
import { getDeployment, reader } from "./chain";
import { CHAIN_ID } from "./config";
import { gasPayer } from "./nest";
import { activity, collections, isZero, same } from "./data";

export interface Stats {
  nests: number;
  /** Nests that signed something, and those that did on two or more days. */
  active: number;
  returned: number;
  signed: number;
  mints: number;
  collections: number;
  sales: number;
  attempts: number;
  /** Unknown while our gas server sleeps, since its address is then unknown too. */
  thieves: number | null;
  /** Mints, sales, listings and transfers per day, oldest first. */
  days: { day: string; count: number }[];
  ours: number;
  /** Our own tries that our gas server carried, taken off the count above. */
  ourTries: number;
  /** True when there is more on chain than this page reads. */
  capped: boolean;
}
const MOST = 5_000;
const PAGE = 500; // one call over everything would pass the node's gas limit
async function pages<T>(read: (offset: number, n: number) => Promise<readonly T[]>): Promise<T[]> {
  const all: T[] = [];
  for (let at = 0; at < MOST; at += PAGE) {
    const some = await read(at, PAGE);
    all.push(...some);
    if (some.length < PAGE) break;
  }
  return all;
}

export async function stats(): Promise<Stats> {
  const d = await getDeployment();
  const payer = await gasPayer();
  const record = (ourRecord as Record<string, { accounts: string[]; relayedTries: number }>)[CHAIN_ID];
  const list = [...(record?.accounts ?? []), d.studio, d.treasury, d.heistNest, d.hatchery].filter((a): a is string => !!a);
  const other = (a: string) => !isZero(a) && !list.some((o) => same(o, a));
  const f = { address: d.nests, abi: nestFactoryAbi } as const;
  const count = Number(await reader.readContract({ ...f, functionName: "nestCount" }));
  const [nests, acts, cols, tries] = await Promise.all([
    Promise.all(Array.from({ length: Math.min(count, MOST) }, (_, i) => reader.readContract({ ...f, functionName: "nestAt", args: [BigInt(count - 1 - i)] }))),
    pages(activity),
    collections(200),
    d.heist ? pages((from, n) => reader.readContract({ address: d.heist!, abi: heistAbi, functionName: "attempts", args: [BigInt(from), BigInt(n)] })) : [],
  ]);
  const theirs = nests.filter(other) as Address[];
  const nonces = await Promise.all(theirs.map((a) => reader.readContract({ address: a, abi: nestAbi, functionName: "nonce" })));
  const isNest = new Set(theirs.map((a) => a.toLowerCase()));
  const by = new Map<string, Set<string>>();
  const perDay = new Map<string, number>();
  for (const a of acts) {
    const who = a.kind === "mint" || a.kind === "sale" ? a.to : a.from; // whoever acted: in a sale that is the buyer
    if (!other(who)) continue;
    const day = new Date(a.time * 1000).toISOString().slice(0, 10);
    perDay.set(day, (perDay.get(day) ?? 0) + 1);
    if (isNest.has(who.toLowerCase())) by.set(who.toLowerCase(), (by.get(who.toLowerCase()) ?? new Set()).add(day));
  }
  // Attempts our gas server carried came from visitors without a wallet, so they count; who they were, nobody knows.
  const fair = tries.filter((t) => same(t.thief, payer) || other(t.thief));
  const ourTries = payer ? record?.relayedTries ?? 0 : 0;
  return {
    nests: theirs.length, active: nonces.filter((n) => n > 0n).length, signed: Number(nonces.reduce((s, n) => s + n, 0n)),
    returned: [...by.values()].filter((x) => x.size > 1).length,
    mints: acts.filter((a) => a.kind === "mint" && other(a.to)).length, sales: acts.filter((a) => a.kind === "sale" && other(a.from) && other(a.to)).length,
    collections: cols.filter((c) => other(c.creator)).length,
    attempts: Math.max(0, fair.length - ourTries), ourTries, capped: nests.length >= MOST || acts.length >= MOST || tries.length >= MOST || cols.length >= 200,
    thieves: !payer ? null : new Set(fair.filter((t) => !same(t.thief, payer)).map((t) => t.thief.toLowerCase())).size,
    days: [...perDay].sort(([a], [b]) => a.localeCompare(b)).slice(-30).map(([day, n]) => ({ day, count: n })), ours: list.length,
  };
}
