import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bytesToHex, concat, encodeAbiParameters, keccak256, parseEther, zeroAddress, zeroHash, type Address, type Hex } from "viem";
import { recoverDigest, signRecovery } from "@qwaddle/nest";
import { BROKEN, CHAIN, NO_PASS, TRUSTED, UNBROKEN, mainKey, world } from "./kit.ts";

const attributes = (uri: string) => JSON.parse(Buffer.from(uri.split(",")[1]!, "base64").toString()).attributes as { trait_type: string; value: string }[];

const KEY = `0x${"11".repeat(32)}` as Hex;

/** A read with only this much gas; viem passes it on but its types leave it out. */
const within = (gas: bigint) => ({ gas }) as {};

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
    assert.equal(await c.read.historyOf([1n]), BROKEN);
    assert.equal((await c.read.tokens([1n, 1n]))[0]!.history, TRUSTED); // lists show what is written; the token itself asks again
    const snap = await w.networkHelpers.takeSnapshot();
    await c.write.report([1n], { account: w.thief.account }); // anyone can make it permanent
    await w.upgrade(eoa.address);
    assert.equal(await c.read.historyOf([1n]), BROKEN);
    await snap.restore();
    await c.write.transferFrom([eoa.address, b.address, 1n], { account: eoa }); // moved by that ordinary key
    assert.equal(await c.read.historyOf([1n]), BROKEN);
    await c.write.reveal([1n]);
    assert.equal(attributes(await c.read.tokenURI([1n])).at(-1)!.value, "Broken");
  });

  it("nobody can break a history by reporting a safe holder", async () => {
    const w = await world();
    const c = await w.launch(await w.openNest(1));
    const a = await w.openNest(2);
    await a.run([w.call(c, "mint", [1n, NO_PASS])]);
    await c.write.report([1n], { account: w.thief.account });
    assert.equal(await c.read.historyOf([1n]), UNBROKEN);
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

  it("an account that may replace its own code is welcome, but never proven", async () => {
    const w = await world();
    const a = await w.viem.deployContract("AccountStand");
    await a.write.addOwner([KEY, w.validators[0]]);
    await w.registry.write.register([a.address, true]);
    const c = await w.launch(await w.openNest(1));
    const m = w.call(c, "mint", [1n, NO_PASS]);
    await a.write.run([m.to, m.data]);
    const nest = await w.openNest(2);
    const t = w.call(c, "transferFrom", [a.address, nest.address, 1n]);
    await a.write.run([t.to, t.data]);
    assert.equal(await c.read.historyOf([1n]), TRUSTED); // back in a Nest, still not Unbroken
    await nest.run([w.call(c, "approve", [a.address, 1n])]);
    await nest.run([w.call(c, "mint", [1n, NO_PASS]), w.call(c, "approve", [a.address, 2n])]);
    const u = w.call(c, "transferFrom", [nest.address, (await w.openNest(3)).address, 2n]);
    await a.write.run([u.to, u.data]);
    assert.equal(await c.read.historyOf([2n]), TRUSTED); // nor when such an account only pressed the button
  });

  it("a hostile holder cannot make the collection or the market unreadable", async () => {
    const w = await world();
    const a = await w.viem.deployContract("AccountStand");
    await a.write.addOwner([KEY, w.validators[0]]);
    await w.registry.write.register([a.address, true]);
    const c = await w.launch(await w.openNest(1), { perAccount: 3 });
    const fan = await w.openNest(2);
    await fan.run([w.call(c, "mint", [2n, NO_PASS])]);
    const m = w.call(c, "mint", [3n, NO_PASS]);
    await a.write.run([m.to, m.data]);
    assert.equal((await c.read.tokens([1n, 5n], within(16_000_000n))).length, 5);
    await w.test.setCode({ address: a.address, bytecode: "0x5b600056" }); // loops for ever
    assert.equal((await c.read.tokens([1n, 5n], within(1_000_000n))).length, 5);
    assert.equal(await c.read.historyOf([3n], within(200_000n)), BROKEN);
    assert.deepEqual(await w.market.read.liveIn([c.address, 1n, 5n], within(1_000_000n)), []);
    await w.test.setCode({ address: a.address, bytecode: "0x620f42405ff3" }); // answers with a million bytes
    assert.equal(await w.hub.read.isOfficialAccount([a.address], within(200_000n)), false);
  });

  it("nobody can starve the question and have a good account written down as Broken", async () => {
    const w = await world();
    const a = await w.viem.deployContract("AccountStand");
    for (let i = 1; i <= 8; i++) await a.write.addOwner([`0x${String(i).repeat(64)}`, w.validators[0]]);
    await w.registry.write.register([a.address, true]);
    const c = await w.launch(await w.openNest(1));
    const m = w.call(c, "mint", [1n, NO_PASS]);
    await a.write.run([m.to, m.data]);
    for (let gas = 60_000n; gas < 700_000n; gas += 20_000n) await c.write.report([1n], { account: w.thief.account, gas }).catch(() => {});
    assert.equal(await c.read.historyOf([1n]), TRUSTED);
  });

  it("a listing dies with the seller's protection, so nobody buys a Broken NFT unawares", async () => {
    const w = await world();
    const c = await w.launch(await w.openNest(1));
    const s = w.alice.account;
    await w.upgrade(s.address, true);
    await c.write.mint([1n, NO_PASS], { account: s });
    await c.write.approve([w.market.address, 1n], { account: s });
    await w.market.write.list([c.address, 1n, 1000n], { account: s });
    assert.equal(await c.read.historyOf([1n]), TRUSTED);
    await w.policy.write.set([s.address, false]);
    assert.equal(await w.market.read.isLive([1n]), false);
    const b = await w.openNest(3);
    await w.viem.assertions.revertWithCustomError(w.market.write.buy([1n, b.address], { account: w.bob.account, value: 1000n }), w.market, "NotLive");
  });

  it("one badge opens the badge door once, for the wallet itself or for its Nest", async () => {
    const w = await world();
    const c = await w.launch(await w.openNest(1), { perAccount: 1, schedule: { passRoot: zeroHash, passStart: 0, badgeStart: 1, publicStart: 0 } });
    const own = w.freshHolder();
    await w.badge.write.give([own.address]);
    await w.upgrade(own.address, true);
    await w.test.impersonateAccount({ address: own.address });
    await w.test.setBalance({ address: own.address, value: w.okb("1") });
    await w.viem.assertions.revertWithCustomError(c.write.mint([1n, NO_PASS], { account: own.address }), c, "NotOpen");
    await c.write.mint([1n, { holder: own.address, proof: [], signature: "0x" }], { account: own.address });
    const n = await w.openNest(2);
    const tree = w.passes([own.address, n.address]);
    await assert.rejects(n.run([w.call(c, "mint", [1n, await w.usePass(tree, own, c.address, n.address)])]));
    assert.equal(await c.read.totalMinted(), 1);
  });

  it("a post-quantum account with a badge gets the early price after the public opening too", async () => {
    const w = await world();
    const c = await w.launch(await w.openNest(1), { price: 500n, earlyPrice: 0n, schedule: { passRoot: zeroHash, passStart: 0, badgeStart: 1, publicStart: 1 } });
    const me = w.alice.account;
    await w.upgrade(me.address, true);
    await w.badge.write.give([me.address]);
    await c.write.mint([1n, { holder: me.address, proof: [], signature: "0x" }], { account: me });
    assert.equal(await c.read.ownerOf([1n]).then((x) => x.toLowerCase()), me.address.toLowerCase());
  });

  it("shrinking the supply shrinks the free reserve with it", async () => {
    const w = await world();
    const creator = await w.openNest(1);
    const c = await w.launch(creator, { maxSupply: 20, reserve: 2 });
    await creator.run([w.call(c, "mintReserve", [1n, creator.address]), w.call(c, "reduceSupply", [10])]);
    assert.equal(await c.read.reserve(), 1);
    await creator.run([w.call(c, "reduceSupply", [5])]);
    assert.deepEqual([await c.read.reserve(), await c.read.reserveMinted()], [1, 1]); // already minted: it stays
    await assert.rejects(creator.run([w.call(c, "mintReserve", [1n, creator.address])]));
  });

  it("sealed art cannot live on a server or under a name that can point elsewhere later", async () => {
    const w = await world();
    const creator = await w.openNest(1);
    const c = await w.found(creator, { art: 2, maxSupply: 3, reserve: 0 });
    const cid = "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";
    const bad = ["http://creator.example/meta/", "ipfs://ipns/creator.example/", "ipfs://../ipns/creator.example/", "ipfs://%2e%2e/ipns/creator.example/", "ar://some-name/",
      `ipfs://${cid}/../../ipns/creator.example/`, `ipfs://${cid}/%2e%2e/`, `ipfs://${cid}/?x=`, `ipfs://${cid}/a#`, `ipfs://${cid}/.`, `ipfs://${cid}/a..b/`];
    for (const base of bad.map((x) => x.padEnd(48, "x/"))) {
      await assert.rejects(creator.run([w.call(w.remote, "set", [c.address, base, ""])]));
    }
    await creator.run([w.call(w.remote, "set", [c.address, `ipfs://${cid}/v1.2/`, ".json"]), w.call(c, "seal")]);
    assert.equal(await c.read.isSealed(), true);
  });

  it("the largest image can be read well within what a node allows", async () => {
    const w = await world();
    const creator = await w.openNest(1);
    const c = await w.found(creator, { art: 1, maxSupply: 1, reserve: 0 });
    const part = bytesToHex(new Uint8Array(24_575).fill(7));
    const head = concat(["0x89504e470d0a1a0a0000000d49484452", bytesToHex(new Uint8Array(24_559).fill(7))]);
    await creator.run([w.call(w.gallery, "add", [c.address, [{ name: "", traits: [], values: [], copies: 1, image: head }]])]);
    for (let i = 0; i < 2; i++) await creator.run([w.call(w.gallery, "addPart", [c.address, part])]);
    await creator.run([w.call(c, "seal"), w.call(c, "mint", [1n, NO_PASS])]);
    await w.networkHelpers.mine(2);
    await c.write.reveal([1n]);
    assert.ok((await c.read.tokenURI([1n], within(16_000_000n))).length > 120_000); // three parts; five need under 30M, and X Layer's RPC stops at 50M
  });
});
