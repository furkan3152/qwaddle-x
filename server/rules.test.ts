import assert from "node:assert/strict";
import { test } from "node:test";
import { collectionAbi, heistAbi, marketAbi, nestAbi, nestFactoryAbi, twinAbi } from "@qwaddle/nest/abi";
import { encodeFunctionData, zeroAddress, type Abi, type Address, type Hex } from "viem";
import { judge, Limit, visitor } from "./rules.ts";

const A = (n: number) => `0x${String(n).padStart(40, "0")}` as Address;
const [nests, market, heist, nest, col, other, payer] = [1, 2, 3, 4, 5, 6, 7].map(A) as Address[];
const p = { nests: nests!, market: market!, heist: heist!, payer: payer!, isNest: async (a: Address) => a === nest, isCollection: async (a: Address) => a === col };
const enc = (abi: unknown, functionName: string, args: unknown[]) => encodeFunctionData({ abi: abi as Abi, functionName, args });
const run = (calls: { to: Address; value: bigint; data: Hex }[]) => enc(nestAbi, "execute", [calls, 0n, "0x", "0x"]);
const mint = { to: col!, value: 0n, data: enc(collectionAbi, "mint", [1n, { holder: zeroAddress, proof: [], signature: "0x" }]) };

test("pays for a mint, also the first one", async () => {
  assert.equal((await judge(nest!, run([mint]), p)).kind, "mint");
  const first = enc(nestFactoryAbi, "createAndExecute", [`0x${"1".repeat(64)}`, `0x${"2".repeat(64)}`, [mint], 0n, "0x", "0x"]);
  assert.equal((await judge(nests!, first, p)).kind, "mint");
});
test("pays for listing and for heist attempts", async () => {
  const list = [{ to: col!, value: 0n, data: enc(collectionAbi, "approve", [market, 1n]) }, { to: market!, value: 0n, data: enc(marketAbi, "list", [col, 1n, 5n]) }];
  assert.equal((await judge(nest!, run(list), p)).kind, "action");
  assert.equal((await judge(heist!, enc(heistAbi, "attempt", [0, [], 0n, "0x", "0x"]), p)).kind, "heist");
  assert.equal((await judge(other!, enc(twinAbi, "take", [other, "0x"]), { ...p, twin: other! })).kind, "heist");
  await assert.rejects(judge(other!, enc(twinAbi, "transferFrom", [other, other, 1n]), { ...p, twin: other! }));
});
test("refuses everything else", async () => {
  const bad = async (to: Address, data: Hex) => assert.rejects(judge(to, data, p));
  await bad(other!, run([mint])); // not a Nest
  await bad(nest!, run([{ ...mint, value: 1n }])); // moves OKB
  await bad(nest!, run([{ ...mint, to: other! }])); // unknown contract
  await bad(nest!, run([{ to: col!, value: 0n, data: enc(collectionAbi, "seal", []) }])); // creators pay for launches
  await bad(nest!, run([{ to: col!, value: 0n, data: enc(collectionAbi, "approve", [other, 1n]) }])); // the way NFTs get stolen
  await bad(nest!, run([]));
  await bad(nest!, run(Array(7).fill(mint)));
  await bad(nest!, "0x12345678");
  await bad(nests!, enc(nestFactoryAbi, "create", [`0x${"1".repeat(64)}`, `0x${"2".repeat(64)}`]));
});
test("pays for a recovery, which only the recovery key can start", async () => {
  assert.equal((await judge(nest!, enc(nestAbi, "startRecovery", [`0x${"1".repeat(64)}`, "0x"]), p)).kind, "action");
  assert.equal((await judge(nest!, enc(nestAbi, "finishRecovery", []), p)).kind, "action");
  await assert.rejects(judge(other!, enc(nestAbi, "finishRecovery", []), p));
});
test("limits per visitor and forgets after a while", () => {
  const l = new Limit(2, 1000);
  assert.deepEqual([l.take("a", 0), l.take("a", 1), l.take("a", 2), l.take("b", 2), l.take("a", 1500)], [true, true, false, true, true]);
});
test("a visitor cannot choose who they are", () => {
  assert.equal(visitor("1.1.1.1, 2.2.2.2", "10.0.0.1", 0), "10.0.0.1");
  assert.equal(visitor("fake, 2.2.2.2", "10.0.0.1", 1), "2.2.2.2");
  assert.equal(visitor("fake, 2.2.2.2, 3.3.3.3", "10.0.0.1", 2), "2.2.2.2");
  assert.equal(visitor(undefined, "10.0.0.1", 1), "10.0.0.1");
  assert.equal(visitor(undefined, "2a00:1:2:3:4:5:6:7", 0), visitor(undefined, "2a00:1:2:3::9", 0));
  assert.notEqual(visitor(undefined, "2a00:1:2:3::9", 0), visitor(undefined, "2a00:1:2:4::9", 0));
});
test("carries anything that repays its gas, and only then", async () => {
  const anything = { to: other!, value: 5n, data: "0x" as Hex };
  await assert.rejects(judge(nest!, run([anything]), p));
  const v = await judge(nest!, run([anything, { to: payer!, value: 70n, data: "0x" }]), p);
  assert.deepEqual([v.kind, v.repays], ["paid", 70n]);
  await assert.rejects(judge(other!, run([anything, { to: payer!, value: 70n, data: "0x" }]), p)); // still only for Nests
});
