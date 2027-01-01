/**
 * What other people did here, worked out in the visitor's own browser from X Layer alone.
 * Our own accounts are left out; they are listed in contracts/our-accounts.json.
 */
import { heistAbi, nestFactoryAbi, nestAbi, qwaddleAbi } from "@qwaddle/nest/abi";
import type { Address } from "viem";
import ourAccounts from "../../../contracts/our-accounts.json";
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
  thieves: number;
  /** Mints, sales, listings and transfers per day, oldest first. */
  days: { day: string; count: number }[];
  ours: number;
}
const MOST = 5_000;

export async function stats(): Promise<Stats> {
  const d = await getDeployment();
  const payer = await gasPayer();
  const list = [...((ourAccounts as Record<string, string[]>)[CHAIN_ID] ?? []), d.studio, d.treasury, d.heistNest].filter((a): a is string => !!a);
  const other = (a: string) => !isZero(a) && !list.some((o) => same(o, a));
  const f = { address: d.nests, abi: nestFactoryAbi } as const;
  const count = Number(await reader.readContract({ ...f, functionName: "nestCount" }));
  const [nests, acts, cols, tries] = await Promise.all([
    Promise.all(Array.from({ length: Math.min(count, MOST) }, (_, i) => reader.readContract({ ...f, functionName: "nestAt", args: [BigInt(count - 1 - i)] }))),
    activity(0, MOST),
    collections(200),
    d.heist ? reader.readContract({ address: d.heist, abi: heistAbi, functionName: "attempts", args: [0n, BigInt(MOST)] }) : [],
  ]);
  const theirs = nests.filter(other) as Address[];
  const nonces = await Promise.all(theirs.map((a) => reader.readContract({ address: a, abi: nestAbi, functionName: "nonce" })));
  const by = new Map<string, Set<string>>();
  const perDay = new Map<string, number>();
  for (const a of acts) {
    const who = a.kind === "mint" ? a.to : a.from;
    if (!other(who)) continue;
    const day = new Date(a.time * 1000).toISOString().slice(0, 10);
    perDay.set(day, (perDay.get(day) ?? 0) + 1);
    by.set(who.toLowerCase(), (by.get(who.toLowerCase()) ?? new Set()).add(day));
  }
  // Attempts our gas server carried came from visitors without a wallet, so they count; who they were, nobody knows.
  const fair = tries.filter((t) => same(t.thief, payer) || other(t.thief));
  return {
    nests: theirs.length, active: nonces.filter((n) => n > 0n).length, signed: Number(nonces.reduce((s, n) => s + n, 0n)),
    returned: [...by.values()].filter((x) => x.size > 1).length,
    mints: acts.filter((a) => a.kind === "mint" && other(a.to)).length, sales: acts.filter((a) => a.kind === "sale" && other(a.from) && other(a.to)).length,
    collections: cols.filter((c) => other(c.creator)).length,
    attempts: fair.length, thieves: new Set(fair.filter((t) => !same(t.thief, payer)).map((t) => t.thief.toLowerCase())).size,
    days: [...perDay].sort(([a], [b]) => a.localeCompare(b)).slice(-30).map(([day, n]) => ({ day, count: n })), ours: list.length,
  };
}
