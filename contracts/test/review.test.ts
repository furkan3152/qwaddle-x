import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { encodeAbiParameters, keccak256, parseEther, zeroAddress, concat, type Address } from "viem";
import { recoverDigest, signRecovery } from "@qwaddle/nest";
import { CHAIN, mainKey, NO_PASS, world } from "./kit.ts";

const attributes = (uri: string) => JSON.parse(Buffer.from(uri.split(",")[1]!, "base64").toString()).attributes as { trait_type: string; value: string }[];

// Found by review before deployment; each test keeps one of them fixed.
describe("Review: fixed", () => {
  it("an upgraded wallet that switches its old key back on breaks the history", async () => {
    const w = await world();
    const c = await w.launch(await w.openNest(1));
    const [a, b] = [await w.openNest(2), await w.openNest(3)];
    const eoa = w.alice.account;
    await a.run([w.call(c, "mint", [1n, NO_PASS])]);
    await w.upgrade(eoa.address, true);
    await a.run([w.call(c, "transferFrom", [a.address, eoa.address, 1n])]);
    await w.upgrade(eoa.address, false); // old key back on
    assert.equal(await w.hub.read.isQuantumSafe([eoa.address]), false);
    await w.networkHelpers.time.increase(365 * 86400);
    assert.equal(await c.read.isUnbroken([1n]), false);
    assert.equal((await c.read.tokens([1n, 1n]))[0]!.unbroken, false);
    const snap = await w.networkHelpers.takeSnapshot();
    await c.write.report([1n], { account: w.thief.account }); // anyone can make it permanent
    await w.upgrade(eoa.address);
    assert.equal(await c.read.isUnbroken([1n]), false);
    await snap.restore();
    await c.write.transferFrom([eoa.address, b.address, 1n], { account: eoa }); // moved by that ordinary key
    assert.equal(await c.read.isUnbroken([1n]), false);
    await c.write.reveal([1n]);
    assert.equal(attributes(await c.read.tokenURI([1n])).at(-1)!.value, "Broken");
  });

  it("nobody can break a history by reporting a safe holder", async () => {
    const w = await world();
    const c = await w.launch(await w.openNest(1));
    const a = await w.openNest(2);
    await a.run([w.call(c, "mint", [1n, NO_PASS])]);
    await c.write.report([1n], { account: w.thief.account });
    assert.equal(await c.read.isUnbroken([1n]), true);
  });

  it("a contract that got onto EoaPolicy's list does not count as an upgraded wallet", async () => {
    const w = await world();
    await w.policy.write.set([w.market.address, true]);
    await w.policy.write.set([w.alice.account.address, true]);
    assert.equal(await w.hub.read.isQuantumSafe([w.market.address]), false);
    assert.equal(await w.hub.read.isQuantumSafe([w.alice.account.address]), false);
  });

  it("a mint estimated right after another one still fits with the flat allowance the site and server add", async () => {
    const w = await world();
    const c = await w.launch(await w.openNest(1), { perAccount: 4 });
    const [a, b] = [await w.openNest(2), await w.openNest(3)];
    const args = await w.signed(b.address, b.key, [w.call(c, "mint", [1n, NO_PASS])]);
    await a.run([w.call(c, "mint", [4n, NO_PASS])]);
    // As the relay and the site do it: estimate now, add 20%, land a block or two later.
    const estimate = await w.pub.estimateContractGas({ account: w.alice.account, address: b.address, abi: b.nest.abi, functionName: "execute", args });
    await w.networkHelpers.mine(2);
    await b.nest.write.execute(args, { account: w.alice.account, gas: (estimate * 12n) / 10n + 150_000n });
  });

  it("a forgotten listing does not come back at its old price", async () => {
    const w = await world();
    const c = await w.launch(await w.openNest(1));
    const s = await w.openNest(2);
    await s.run([w.call(c, "mint", [2n, NO_PASS])]);
    await s.run([w.call(c, "approve", [w.market.address, 1n]), w.call(w.market, "list", [c.address, 1n, 1n])]);
    await s.run([w.call(c, "approve", [zeroAddress, 1n])]);
    assert.equal(await w.market.read.isLive([1n]), false);
    await w.networkHelpers.time.increase(300 * 86400);
    await s.run([w.call(c, "setApprovalForAll", [w.market.address, true]), w.call(w.market, "list", [c.address, 2n, parseEther("50")])]);
    assert.equal(await w.market.read.isLive([1n]), false);
    await assert.rejects(w.market.write.buy([1n, s.address], { account: w.thief.account, value: 1n }));
  });

  it("a creator cannot add their own 'Quantum history' trait", async () => {
    const w = await world();
    const creator = await w.openNest(1);
    const c = await w.launch(creator, {}, false);
    for (const name of ["Quantum history", "QUANTUM History", "  quantum history", "- Quantum history", "Broken? quantum"]) await assert.rejects(creator.run([w.call(w.layers, "addCategory", [c.address, name])]));
    await creator.run([w.call(w.layers, "addCategory", [c.address, "Feather"])]);
  });

  it("a recovery signed before the main key changed is void", async () => {
    const w = await world();
    const n = await w.openNest(2);
    const digest = recoverDigest(CHAIN, n.address, mainKey(9).id, 0n);
    const sig = signRecovery(n.rec, digest);
    await w.publishRecovery(n.rec.id, sig, digest);
    await n.run([w.call(n.nest, "setMainKey", [mainKey(5).id])]);
    await assert.rejects(n.nest.write.startRecovery([mainKey(9).id, sig]));
  });

  it("a published list gives every holder their proof", async () => {
    const w = await world();
    const creator = await w.openNest(1);
    const c = await w.launch(creator);
    const people = Array.from({ length: 1500 }, (_, i) => `0x${(i + 1).toString(16).padStart(40, "0")}` as Address);
    const pack = (a: Address[]) => concat(a);
    await creator.run([w.call(c, "publishList", [pack(people.slice(0, 1200))])]);
    await creator.run([w.call(c, "publishList", [pack(people.slice(1200))])]);
    assert.equal(concat([await c.read.listPart([0n]), await c.read.listPart([1n])]), pack(people));
    await assert.rejects(c.write.publishList(["0x1234"]));
    await creator.run([w.call(c, "clearList")]);
    assert.equal(await c.read.listParts(), 0n);
  });

  it("if EoaPolicy stops answering, Nests and ordinary wallets carry on", async () => {
    const w = await world();
    const c = await w.launch(await w.openNest(1));
    const [a, b] = [await w.openNest(2), await w.openNest(3)];
    await a.run([w.call(c, "mint", [1n, NO_PASS])]);
    await b.run([w.call(c, "mint", [1n, NO_PASS])]);
    await w.upgrade(w.alice.account.address, true);
    await b.run([w.call(c, "transferFrom", [b.address, w.alice.account.address, 2n])]);
    await w.test.setCode({ address: w.policy.address, bytecode: "0xfe" });
    await a.run([w.call(c, "transferFrom", [a.address, b.address, 1n])]);
    await b.run([w.call(c, "transferFrom", [b.address, w.bob.account.address, 1n])]);
    // Only an upgraded wallet has to wait, rather than have its history marked wrongly for good.
    await assert.rejects(c.write.transferFrom([w.alice.account.address, b.address, 2n], { account: w.alice.account }));
  });

  it("documents a limit: if nobody at all reveals for 8,191 blocks, the draw is repeated", async () => {
    const w = await world();
    const c = await w.launch(await w.openNest(1));
    const n = await w.openNest(2);
    await n.run([w.call(c, "mint", [1n, NO_PASS])]);
    await w.networkHelpers.mine(2);
    const b = await c.read.drawBlockOf([1n]);
    const seedOf = async (at: bigint) => keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "address" }, { type: "uint256" }], [(await w.pub.getBlock({ blockNumber: at })).hash!, c.address, 1n]));
    const known = await seedOf(b);
    await w.networkHelpers.mine(8192);
    await c.write.reveal([1n]);
    await w.networkHelpers.mine(2);
    await c.write.reveal([1n]);
    const [t] = await c.read.tokens([1n, 1n]);
    assert.notEqual(t!.seed, known);
    assert.equal(t!.seed, await seedOf(await c.read.drawBlockOf([1n])));
  });
});

describe("Review: holds", () => {
  it("a front-created Nest does not block createAndExecute, and value cannot be lost", async () => {
    const w = await world();
    const n = await w.openNest(7);
    const args = await w.signed(n.address, n.key, [], { nonce: 0n });
    await w.nests.write.createAndExecute([n.key.id, n.rec.id, ...args], { account: w.thief.account, value: 5n });
    assert.equal(await n.nest.read.nonce(), 1n);
    assert.equal(await w.pub.getBalance({ address: n.address }), 5n);
  });
  it("the Nest implementation obeys nobody and the Collection implementation cannot be initialised", async () => {
    const w = await world();
    const impl = await w.viem.getContractAt("Nest", await w.nests.read.implementation());
    const k = await w.openNest(8);
    const args = await w.signed(impl.address, k.key, [], { nonce: 0n });
    await w.viem.assertions.revertWithCustomError(impl.write.execute(args), impl, "BadSignature");
    const c = await w.viem.getContractAt("Collection", await w.hub.read.collectionImplementation());
    assert.equal(await c.read.creator(), "0x0000000000000000000000000000000000000001");
  });
  it("a buyer cannot starve the seller's payment of gas", async () => {
    const w = await world();
    const c = await w.launch(await w.openNest(1));
    const s = await w.openNest(2);
    await s.run([w.call(c, "mint", [1n, NO_PASS])]);
    await s.run([w.call(c, "approve", [w.market.address, 1n]), w.call(w.market, "list", [c.address, 1n, 1000n])]);
    const b = await w.openNest(3);
    const snap = await w.networkHelpers.takeSnapshot();
    let bought = 0;
    for (let gas = 150_000n; gas < 420_000n; gas += 3_000n) {
      try { await w.market.write.buy([1n, b.address], { account: w.thief.account, value: 1000n, gas }); } catch { continue; }
      bought++;
      assert.equal(await w.market.read.owed([s.address]), 0n);
      assert.equal(await w.market.read.owed([w.bob.account.address]), 0n);
      await snap.restore();
    }
    assert.ok(bought > 0);
  });
});
