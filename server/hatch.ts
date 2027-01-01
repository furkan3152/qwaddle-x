/**
 * The chick's nest. A Genesis penguin that stayed Unbroken in its Nest for a day brings its holder a
 * free chick; this finds those holders and adds them to the list of the Chicks collection.
 *
 * It signs with the ML-DSA-65 key of one Nest whose only possession is that collection. Whoever took
 * this key could hand out chicks and nothing else: no fees, no Genesis, nobody's NFTs.
 */
import { executeDigest, signMain, type Call, type MainKey } from "@qwaddle/nest";
import { collectionAbi, nestAbi } from "@qwaddle/nest/abi";
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import { concat, encodeFunctionData, type Address, type Hex, type PublicClient } from "viem";

export interface Hatchery {
  chain: number;
  genesis: Address;
  chicks: Address;
  /** The Nest that made the Chicks collection. */
  nest: Address;
  /** Accounts of ours, which get none. */
  ours: Address[];
  /** How many blocks a penguin has to stay. */
  after: bigint;
}
/** The list stays in few pieces, so that a visitor's browser reads it quickly. */
const MANY = 30;
const ONE_PIECE = 600;

/** One transaction that adds everybody who got there since the last time, or null if nobody did. */
export async function hatch(pub: PublicClient, key: MainKey, h: Hatchery): Promise<{ to: Address; data: Hex; fresh: number } | null> {
  const nest = { address: h.nest, abi: nestAbi } as const;
  if ((await pub.readContract({ ...nest, functionName: "mainKey" })) !== key.id) return null; // not handed over to us
  const genesis = { address: h.genesis, abi: collectionAbi } as const;
  const chicks = { address: h.chicks, abi: collectionAbi } as const;
  const [minted, n, t] = await Promise.all([
    pub.readContract({ ...genesis, functionName: "totalMinted" }),
    pub.readContract({ ...chicks, functionName: "listParts" }),
    pub.readContract({ ...chicks, functionName: "terms" }),
  ]);
  if (!minted) return null;
  const parts = await Promise.all(Array.from({ length: Number(n) }, (_, i) => pub.readContract({ ...chicks, functionName: "listPart", args: [BigInt(i)] })));
  const known = parts.flatMap((p) => p.slice(2).toLowerCase().match(/.{40}/g) ?? []).map((a) => `0x${a}` as Address);
  const seen = new Set<Address>([...known, ...h.ours.map((a) => a.toLowerCase() as Address)]);

  const [tokens, now] = await Promise.all([pub.readContract({ ...genesis, functionName: "tokens", args: [1n, BigInt(minted)] }), pub.getBlockNumber({ cacheTime: 0 })]);
  const fresh: Address[] = [];
  for (const [i, token] of tokens.entries()) {
    const owner = token.owner.toLowerCase() as Address;
    if (token.history !== 0 || seen.has(owner) || fresh.length === ONE_PIECE) continue;
    // Tokens are minted in order, so everything after the first young one is younger still.
    if (now - BigInt(await pub.readContract({ ...genesis, functionName: "drawBlockOf", args: [BigInt(i + 1)] })) < h.after) break;
    seen.add(owner);
    fresh.push(owner);
  }
  if (!fresh.length) return null;

  const all = [...known, ...fresh];
  const on = (functionName: string, args: unknown[] = []): Call => ({ to: h.chicks, value: 0n, data: encodeFunctionData({ abi: collectionAbi, functionName, args } as never) });
  const [, , badgeStart, publicStart, perAccount, earlyPrice, publicPrice] = t;
  const passRoot = StandardMerkleTree.of(all.map((a) => [a]), ["address"]).root as Hex;
  const calls = [
    ...(n >= MANY && all.length <= ONE_PIECE ? [on("clearList"), on("publishList", [concat(all)])] : [on("publishList", [concat(fresh)])]),
    on("setTerms", [{ passRoot, passStart: 1, badgeStart, publicStart, perAccount, earlyPrice, publicPrice }]), // in the same transaction, so list and root always match
  ];
  const [nonce, block] = await Promise.all([pub.readContract({ ...nest, functionName: "nonce" }), pub.getBlock()]);
  const deadline = block.timestamp + 600n;
  const args = [calls, deadline, key.publicKey, signMain(key, executeDigest(h.chain, h.nest, calls, nonce, deadline))] as const;
  return { to: h.nest, data: encodeFunctionData({ abi: nestAbi, functionName: "execute", args }), fresh: fresh.length };
}
