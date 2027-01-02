/**
 * What the gas server pays for. It holds one ordinary key with a few cents of OKB and can only
 * carry batches that a Nest's own key signed, so the worst a bug here can cost is that gas.
 */
import { collectionAbi, heistAbi, marketAbi, nestAbi, nestFactoryAbi, twinAbi } from "@qwaddle/nest/abi";
import { decodeFunctionData, type Abi, type Address, type Hex } from "viem";

export interface Places {
  nests: Address;
  market: Address;
  /** Our own gas-paying address. */
  payer: Address;
  heist?: Address;
  twin?: Address;
  /** Asked of the chain. */
  isNest: (a: Address) => Promise<boolean>;
  isCollection: (a: Address) => Promise<boolean>;
}
export interface Verdict {
  /** Whose budget this comes from. */
  who: string;
  /** "paid": the batch itself pays us back `repays`, so it may do anything the Nest's owner signed. */
  kind: "mint" | "action" | "heist" | "twin" | "paid";
  repays: bigint;
}

const same = (a: string, b?: string) => !!b && a.toLowerCase() === b.toLowerCase();
const fnOf = (abi: Abi, data: Hex) => decodeFunctionData({ abi, data });
const NO = "We do not pay for this one.";
export const MAX_CALLS = 6;
/** Bytes of calldata: for free, and when the batch repays us. X Layer itself takes 128 KB. */
export const MAX_FREE = 24_000;
export const MAX_PAID = 125_000;

/** Throws a sentence for the visitor when the server will not send it. */
export async function judge(to: Address, data: Hex, p: Places): Promise<Verdict> {
  const size = data.length / 2;
  if (size > MAX_PAID) throw new Error("Too large for one transaction.");
  if (same(to, p.heist)) {
    if (size > MAX_FREE || fnOf(heistAbi as Abi, data).functionName !== "attempt") throw new Error(NO);
    return { who: "heist", kind: "heist", repays: 0n };
  }
  if (same(to, p.twin)) {
    if (size > MAX_FREE || fnOf(twinAbi as Abi, data).functionName !== "take") throw new Error(NO);
    return { who: "twin", kind: "twin", repays: 0n };
  }
  let nest: string;
  let calls: { to: Address; value: bigint; data: Hex }[];
  if (same(to, p.nests)) {
    const d = fnOf(nestFactoryAbi as Abi, data);
    if (d.functionName !== "createAndExecute") throw new Error(NO);
    nest = `${d.args![0]}:${d.args![1]}`;
    calls = d.args![2] as typeof calls;
  } else {
    if (!(await p.isNest(to))) throw new Error(NO);
    const d = fnOf(nestAbi as Abi, data);
    // Someone who lost their key has no wallet to pay with either. Only the recovery key can make these work.
    if (size <= MAX_FREE && ["startRecovery", "finishRecovery"].includes(d.functionName)) return { who: to.toLowerCase(), kind: "action", repays: 0n };
    if (d.functionName !== "execute") throw new Error(NO);
    nest = to.toLowerCase();
    calls = d.args![0] as typeof calls;
  }
  const repays = calls.filter((c) => same(c.to, p.payer) && c.data === "0x").reduce((s, c) => s + c.value, 0n);
  if (repays > 0n) return { who: nest, kind: "paid", repays };

  if (size > MAX_FREE || !calls.length || calls.length > MAX_CALLS) throw new Error(NO);
  let kind: Verdict["kind"] = "action";
  for (const c of calls) {
    if (c.value !== 0n) throw new Error("This one moves OKB, so it pays its own gas.");
    if (same(c.to, p.market)) {
      if (!["list", "cancel"].includes(fnOf(marketAbi as Abi, c.data).functionName)) throw new Error(NO);
    } else if (same(c.to, nest)) {
      if (!["cancelRecovery", "setRecoveryKey", "setMainKey"].includes(fnOf(nestAbi as Abi, c.data).functionName)) throw new Error(NO);
    } else if (await p.isCollection(c.to)) {
      const d = fnOf(collectionAbi as Abi, c.data);
      if (d.functionName === "mint") kind = "mint";
      // Approving anyone but the market is never needed here, and is how NFTs get stolen elsewhere.
      else if (d.functionName === "approve" ? !same(String(d.args![0]), p.market) && !/^0x0+$/.test(String(d.args![0])) : d.functionName !== "transferFrom") throw new Error(NO);
    } else throw new Error(NO);
  }
  return { who: nest, kind, repays: 0n };
}

/** Whether a batch mints from this collection, whoever pays for it. */
export function mintsFrom(to: Address, data: Hex, collection: Address, nests: Address): boolean {
  const calls = (same(to, nests) ? fnOf(nestFactoryAbi as Abi, data).args![2] : fnOf(nestAbi as Abi, data).args![0]) as { to: Address; data: Hex }[];
  return Array.isArray(calls) && calls.some((c) => same(c.to, collection) && fnOf(collectionAbi as Abi, c.data).functionName === "mint");
}

/** Counts per key in a sliding window. */
export class Limit {
  private seen = new Map<string, number[]>();
  readonly max: number;
  readonly ms: number;
  constructor(max: number, ms: number) {
    this.max = max;
    this.ms = ms;
  }
  /** Whether the next `take` would be refused. */
  full(key: string, now = Date.now()): boolean {
    return (this.seen.get(key) ?? []).filter((t) => now - t < this.ms).length >= this.max;
  }
  take(key: string, now = Date.now()): boolean {
    const recent = (this.seen.get(key) ?? []).filter((t) => now - t < this.ms);
    if (recent.length >= this.max) {
      this.seen.set(key, recent);
      return false;
    }
    recent.push(now);
    this.seen.set(key, recent);
    if (this.seen.size > 20_000) for (const [k, v] of this.seen) if (now - v.at(-1)! > this.ms) this.seen.delete(k);
    return true;
  }
}

/**
 * Where a request comes from. Proxies append to X-Forwarded-For, so with `proxies` of ours in
 * front, the entry that many places from the right is the first one a visitor could not write.
 */
export function visitor(header: string | string[] | undefined, socket: string | undefined, proxies: number): string {
  const seen = String(header ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const at = (proxies > 0 && seen.at(-proxies)) || socket || "unknown";
  // One home or phone usually owns a whole IPv6 /64: the first four groups.
  return at.includes(":") && !at.includes(".") ? expand(at).slice(0, 4).join(":") : at;
}

const expand = (ip: string): string[] => {
  const [head = "", tail] = ip.split("::");
  const a = head.split(":").filter(Boolean);
  const b = (tail ?? "").split(":").filter(Boolean);
  return tail === undefined ? a : [...a, ...Array<string>(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b];
};
