/**
 * What the gas server pays for. It holds one ordinary key with a few cents of OKB and can only
 * carry batches that a Nest's own key signed, so the worst a bug here can cost is that gas.
 */
import { collectionAbi, heistAbi, marketAbi, nestAbi, nestFactoryAbi } from "@qwaddle/nest/abi";
import { decodeFunctionData, type Abi, type Address, type Hex } from "viem";

export interface Places {
  nests: Address;
  market: Address;
  heist?: Address;
  /** Asked of the chain. */
  isNest: (a: Address) => Promise<boolean>;
  isCollection: (a: Address) => Promise<boolean>;
}
export interface Verdict {
  /** Whose budget this comes from. */
  who: string;
  kind: "mint" | "action" | "heist";
}

const same = (a: string, b?: string) => !!b && a.toLowerCase() === b.toLowerCase();
const fnOf = (abi: Abi, data: Hex) => decodeFunctionData({ abi, data });
export const MAX_CALLS = 6;

/** Throws a sentence for the visitor when the server will not pay. */
export async function judge(to: Address, data: Hex, p: Places): Promise<Verdict> {
  if (data.length > 2 * 24_000) throw new Error("Too large for a free ride. Your wallet can send it.");
  if (same(to, p.heist)) {
    const { functionName } = fnOf(heistAbi as Abi, data);
    if (functionName !== "attempt") throw new Error("Not something we pay for");
    return { who: "heist", kind: "heist" };
  }
  let nest: string;
  let calls: { to: Address; value: bigint; data: Hex }[];
  if (same(to, p.nests)) {
    const d = fnOf(nestFactoryAbi as Abi, data);
    if (d.functionName !== "createAndExecute") throw new Error("Not something we pay for");
    nest = `${d.args![0]}:${d.args![1]}`;
    calls = d.args![2] as typeof calls;
  } else {
    if (!(await p.isNest(to))) throw new Error("Not something we pay for");
    const d = fnOf(nestAbi as Abi, data);
    if (d.functionName !== "execute") throw new Error("Not something we pay for");
    nest = to.toLowerCase();
    calls = d.args![0] as typeof calls;
  }
  if (!calls.length || calls.length > MAX_CALLS) throw new Error("Not something we pay for");
  let kind: Verdict["kind"] = "action";
  for (const c of calls) {
    if (c.value !== 0n) throw new Error("This one moves OKB, so your own wallet pays its gas.");
    if (same(c.to, p.market)) {
      if (!["list", "cancel"].includes(fnOf(marketAbi as Abi, c.data).functionName)) throw new Error("Not something we pay for");
    } else if (same(c.to, nest)) {
      if (!["cancelRecovery", "setRecoveryKey", "setMainKey"].includes(fnOf(nestAbi as Abi, c.data).functionName)) throw new Error("Not something we pay for");
    } else if (await p.isCollection(c.to)) {
      const f = fnOf(collectionAbi as Abi, c.data).functionName;
      if (f === "mint") kind = "mint";
      else if (!["approve", "transferFrom"].includes(f)) throw new Error("Launching is on you: your own wallet pays its gas.");
    } else throw new Error("Not something we pay for");
  }
  return { who: nest, kind };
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
  return (proxies > 0 && seen.at(-proxies)) || socket || "unknown";
}
