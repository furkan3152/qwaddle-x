import assert from "node:assert/strict";
import { test } from "node:test";
import { mainKeyFrom, type Call } from "@qwaddle/nest";
import { collectionAbi, nestAbi } from "@qwaddle/nest/abi";
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import { decodeFunctionData, zeroHash, type Address, type PublicClient } from "viem";
import { hatch } from "./hatch.ts";

const A = (n: number) => `0x${String(n).padStart(40, "0")}` as Address;
const [nest, genesis, chicks, studio, ann, bob, cem, dan] = [1, 2, 3, 4, 5, 6, 7, 8].map(A) as [Address, Address, Address, Address, Address, Address, Address, Address];
const key = mainKeyFrom(new Uint8Array(32).fill(7));
const h = { chain: 196, genesis, chicks, nest, ours: [studio], after: 100n };

/** A chain with these penguins: who holds each, its history, and the block it was born in. Now is block 1,000. */
const chain = (owner: string, list: Address[], penguins: [Address, number, bigint][]) => ({
  readContract: async ({ functionName, args }: { functionName: string; args?: bigint[] }) => ({
    mainKey: owner, nonce: 3n, totalMinted: penguins.length, listParts: list.length ? 1n : 0n,
    listPart: `0x${list.map((a) => a.slice(2)).join("")}`,
    terms: [zeroHash, 0, 1, 0, 1, 0n, 0n],
    tokens: penguins.map(([o, history]) => ({ owner: o, history })),
    drawBlockOf: args && penguins[Number(args[0]) - 1]?.[2],
  })[functionName],
  getBlockNumber: async () => 1_000n,
  getBlock: async () => ({ timestamp: 5n }),
}) as unknown as PublicClient;

test("adds holders whose penguin stayed Unbroken for long enough, each once", async () => {
  const r = await hatch(chain(key.id, [ann], [[studio, 0, 1n], [ann, 0, 1n], [bob, 0, 2n], [bob, 0, 3n], [cem, 2, 4n], [dan, 0, 950n]]), key, h);
  assert.equal(r?.fresh, 1);
  assert.equal(r.to, nest);
  const calls = decodeFunctionData({ abi: nestAbi, data: r.data }).args![0] as Call[];
  const [list, terms] = calls.map((c) => decodeFunctionData({ abi: collectionAbi, data: c.data }));
  assert.deepEqual([list!.functionName, list!.args], ["publishList", [bob]]);
  const t = terms!.args![0] as { passRoot: string; passStart: number; badgeStart: number; publicStart: number };
  assert.equal(t.passRoot, StandardMerkleTree.of([[ann], [bob]], ["address"]).root);
  assert.deepEqual([t.passStart, t.badgeStart, t.publicStart], [1, 1, 0]); // the list opens, nothing else changes
});
test("does nothing without a newcomer, or before the Nest is handed over", async () => {
  assert.equal(await hatch(chain(key.id, [ann], [[ann, 0, 1n]]), key, h), null);
  assert.equal(await hatch(chain(zeroHash, [], [[ann, 0, 1n]]), key, h), null);
});
