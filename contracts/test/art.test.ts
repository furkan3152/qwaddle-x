import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bytesToHex, concat, hexToBytes, parseEther, zeroHash, type Hex } from "viem";
import { BROKEN, NO_PASS, TRUSTED, UNBROKEN, world } from "./kit.ts";

const json = (uri: string) => JSON.parse(Buffer.from(uri.slice(uri.indexOf(",") + 1), "base64").toString());
const PNG = "0x89504e470d0a1a0a0000000d49484452" as Hex;
const picture = (n: number, size = 40): Hex => concat([PNG, bytesToHex(new Uint8Array(size).fill(n))]);
const piece = (n: number, over: object = {}) => ({ name: `Piece ${n}`, traits: ["Mood"], values: [`M${n}`], copies: 1, image: picture(n), ...over });
type World = Awaited<ReturnType<typeof world>>;

async function pictures(w: World, pieces: object[], over: object = {}) {
  const creator = await w.openNest(1);
  const supply = (pieces as { copies: number }[]).reduce((s, p) => s + p.copies, 0);
  const c = await w.found(creator, { art: 1, maxSupply: supply, reserve: 0, perAccount: supply, ...over });
  await creator.run([w.call(w.gallery, "add", [c.address, pieces]), w.call(c, "seal")]);
  return { creator, c };
}
const mintAll = async (w: World, c: { address: Hex; abi: any }, n: bigint) => {
  const fan = await w.openNest(2);
  await fan.run([w.call(c, "mint", [n, NO_PASS])]);
  await w.networkHelpers.mine(2);
  await (await w.viem.getContractAt("Collection", c.address)).write.reveal([100n]);
  return fan;
};

describe("Finished images", () => {
  it("deals every one-of-one exactly once, in random order", async () => {
    const w = await world();
    const { c } = await pictures(w, Array.from({ length: 12 }, (_, i) => piece(i + 1)), { shuffled: true });
    await mintAll(w, c, 12n);
    const slots = (await c.read.tokens([1n, 12n])).map((t) => t.slot);
    assert.deepEqual([...slots].sort((a, b) => a - b), Array.from({ length: 12 }, (_, i) => i + 1));
    assert.notDeepEqual(slots, [...slots].sort((a, b) => a - b), "the order is not the upload order");
    for (const [i, slot] of slots.entries()) {
      const meta = json(await c.read.tokenURI([BigInt(i + 1)]));
      assert.equal(meta.name, `Piece ${slot}`);
      assert.deepEqual(meta.attributes, [{ trait_type: "Mood", value: `M${slot}` }, { trait_type: "Quantum history", value: "Unbroken" }]);
      assert.deepEqual(Buffer.from(meta.image.split(",")[1], "base64"), Buffer.from(hexToBytes(picture(slot))));
    }
  });

  it("keeps the upload order when asked to", async () => {
    const w = await world();
    const { c } = await pictures(w, [piece(1), piece(2), piece(3)]);
    await mintAll(w, c, 3n);
    assert.deepEqual((await c.read.tokens([1n, 3n])).map((t) => t.slot), [1, 2, 3]);
  });

  it("makes an edition from one image, and numbers its copies", async () => {
    const w = await world();
    const { c } = await pictures(w, [piece(7, { name: "", traits: [], values: [], copies: 5 })]);
    await mintAll(w, c, 5n);
    assert.equal(json(await c.read.tokenURI([4n])).name, "Test Birds #4");
    assert.equal(await w.gallery.read.pieceAt([c.address, 4n]), 0n);
  });

  it("respects the number of copies of each image", async () => {
    const w = await world();
    const { c } = await pictures(w, [piece(1, { copies: 1 }), piece(2, { copies: 3 }), piece(3, { copies: 6 })], { shuffled: true });
    await mintAll(w, c, 10n);
    const got = new Map<string, number>();
    for (let i = 1n; i <= 10n; i++) {
      const v = json(await c.read.tokenURI([i])).attributes[0].value;
      got.set(v, (got.get(v) ?? 0) + 1);
    }
    assert.deepEqual([got.get("M1"), got.get("M2"), got.get("M3")], [1, 3, 6]);
  });

  it("puts a large image back together from its parts", async () => {
    const w = await world();
    const creator = await w.openNest(1);
    const c = await w.found(creator, { art: 1, maxSupply: 1, reserve: 0 });
    const [head, tail] = [picture(1, 24_000), bytesToHex(new Uint8Array(20_000).fill(9))];
    await creator.run([w.call(w.gallery, "add", [c.address, [piece(1, { image: head })]])]);
    await creator.run([w.call(w.gallery, "addPart", [c.address, tail]), w.call(c, "seal")]);
    assert.equal(await w.gallery.read.image([c.address, 0n]), concat([head, tail]));
    assert.equal(await w.gallery.read.partCount([c.address, 0n]), 2n);
  });

  it("refuses strangers, files that are not images, wrong counts and changes after the seal", async () => {
    const w = await world();
    const creator = await w.openNest(1);
    const thief = await w.openNest(3);
    const c = await w.found(creator, { art: 1, maxSupply: 2, reserve: 0 });
    const { revertWithCustomError: refuses } = w.viem.assertions;
    const add = (p: object) => w.call(w.gallery, "add", [c.address, [p]]);
    await refuses(thief.run([add(piece(1))]), w.gallery, "NotCreator");
    await refuses(creator.run([add(piece(1, { image: bytesToHex(new TextEncoder().encode("<svg onload=alert(1)>")) }))]), w.gallery, "BadArt");
    await refuses(creator.run([add(piece(1, { copies: 0 }))]), w.gallery, "BadArt");
    await assert.rejects(creator.run([add(piece(1, { traits: ["Quantum history"], values: ["Unbroken"] }))]));
    await assert.rejects(creator.run([add(piece(1, { name: 'x","image":"' }))]));
    await creator.run([add(piece(1))]);
    await refuses(creator.run([w.call(c, "seal")]), c, "ArtNotReady");
    await creator.run([add(piece(2)), w.call(c, "seal")]);
    await refuses(creator.run([add(piece(3))]), w.gallery, "IsSealed");
    await refuses(creator.run([w.call(w.gallery, "addPart", [c.address, "0x01"])]), w.gallery, "IsSealed");
  });
});

describe("Art that lives elsewhere", () => {
  it("points to the metadata of the copy a token was dealt", async () => {
    const w = await world();
    const creator = await w.openNest(1);
    const c = await w.found(creator, { art: 2, maxSupply: 3, reserve: 0, perAccount: 3 });
    await w.viem.assertions.revertWithCustomError(creator.run([w.call(c, "seal")]), c, "ArtNotReady");
    await creator.run([w.call(w.remote, "set", [c.address, "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi/", ".json"]), w.call(c, "seal")]);
    await mintAll(w, c, 3n);
    assert.equal(await c.read.tokenURI([2n]), "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi/2.json");
  });
});

describe("Selling terms", () => {
  it("lets the creator change price, limit and doors, and never overcharges a mint in flight", async () => {
    const w = await world();
    const creator = await w.openNest(1);
    const c = await w.launch(creator, { price: 100n });
    const fan = await w.openNest(2);
    await creator.run([w.call(c, "setTerms", [w.terms({ ...w.DEFAULTS, price: 300n, perAccount: 1 })])]);
    await w.viem.assertions.revertWithCustomError(fan.run([w.call(c, "mint", [1n, NO_PASS], 100n)], { value: 100n }), c, "WrongPayment");
    await fan.run([w.call(c, "mint", [1n, NO_PASS], 300n)], { value: 300n });
    await w.viem.assertions.revertWithCustomError(fan.run([w.call(c, "mint", [1n, NO_PASS], 300n)], { value: 300n }), c, "AccountLimit");
    await w.viem.assertions.revertWithCustomError(fan.run([w.call(c, "setTerms", [w.terms(w.DEFAULTS)])]), c, "NotCreator");
  });

  it("gives pass holders the early price, also while the public door is open", async () => {
    const w = await world();
    const holder = w.freshHolder();
    const tree = w.passes([holder.address, w.freshHolder().address]);
    const c = await w.launch(await w.openNest(1), { price: 500n, earlyPrice: 0n, schedule: { passRoot: tree.root as Hex, passStart: 1, badgeStart: 0, publicStart: 1 } });
    const fan = await w.openNest(2);
    await fan.run([w.call(c, "mint", [1n, await w.usePass(tree, holder, c.address, fan.address)])]);
    await fan.run([w.call(c, "mint", [1n, NO_PASS], 500n)], { value: 500n });
    assert.equal(await c.read.totalMinted(), 2);
  });

  it("a Nest that is on the list itself needs no second signature", async () => {
    const w = await world();
    const fan = await w.openNest(2);
    const tree = w.passes([fan.address, w.freshHolder().address]);
    const c = await w.launch(await w.openNest(1), { schedule: { passRoot: tree.root as Hex, passStart: 1, badgeStart: 0, publicStart: 0 } });
    const pass = { holder: fan.address, proof: tree.getProof([fan.address]) as Hex[], signature: "0x" as Hex };
    const thief = await w.openNest(3);
    await assert.rejects(thief.run([w.call(c, "mint", [1n, pass])]));
    await fan.run([w.call(c, "mint", [1n, pass])]);
  });

  it("can end a mint early, taking only from the creator's own reserve", async () => {
    const w = await world();
    const creator = await w.openNest(1);
    const c = await w.launch(creator, { maxSupply: 20, reserve: 2, perAccount: 5 });
    const fan = await w.openNest(2);
    await fan.run([w.call(c, "mint", [4n, NO_PASS])]);
    for (const n of [20, 21, 3]) await w.viem.assertions.revertWithCustomError(creator.run([w.call(c, "reduceSupply", [n])]), c, "BadConfig");
    await creator.run([w.call(c, "mintReserve", [1n, creator.address]), w.call(c, "reduceSupply", [5])]);
    assert.deepEqual([await c.read.maxSupply(), await c.read.reserve()], [5, 1]);
    await w.viem.assertions.revertWithCustomError(fan.run([w.call(c, "mint", [1n, NO_PASS])]), c, "SoldOut");
    await w.viem.assertions.revertWithCustomError(creator.run([w.call(c, "mintReserve", [1n, creator.address])]), c, "SoldOut");
    assert.equal(await c.read.totalMinted(), 5);
  });

  it("still deals unique art after the supply was reduced", async () => {
    const w = await world();
    const { creator, c } = await pictures(w, Array.from({ length: 10 }, (_, i) => piece(i + 1)), { shuffled: true });
    await creator.run([w.call(c, "reduceSupply", [6])]);
    await mintAll(w, c, 6n);
    const slots = (await c.read.tokens([1n, 6n])).map((t) => t.slot);
    assert.equal(new Set(slots).size, 6);
    assert.ok(slots.every((s) => s >= 1 && s <= 10));
  });

  it("lets the creator edit the page and the payout, with https links only", async () => {
    const w = await world();
    const creator = await w.openNest(1);
    const c = await w.launch(creator);
    await creator.run([w.call(c, "setAbout", ["New words", "https://frogs.example"]), w.call(c, "setPayout", [creator.address])]);
    const meta = json(await c.read.contractURI());
    assert.deepEqual([meta.description, meta.external_link], ["New words", "https://frogs.example"]);
    await w.viem.assertions.revertWithCustomError(creator.run([w.call(c, "setAbout", ["", "javascript:alert(1)"])]), c, "BadConfig");
    assert.equal((await c.read.royaltyInfo([1n, 1000n]))[0].toLowerCase(), creator.address.toLowerCase());
  });
});

describe("X Layer's own post-quantum accounts", () => {
  const key = (n: number) => `0x${String(n).repeat(64)}` as Hex;
  async function official(w: World, validator: Hex = w.validators[0]) {
    const a = await w.viem.deployContract("AccountStand");
    await a.write.addOwner([key(1), validator]);
    await w.registry.write.register([a.address, true]);
    return a;
  }

  it("counts one owned only by ML-DSA-65 keys, and stops when another kind of owner joins", async () => {
    const w = await world();
    const a = await official(w);
    assert.equal(await w.hub.read.isQuantumSafe([a.address]), true);
    await a.write.addOwner([key(2), w.validators[1]]);
    assert.equal(await w.hub.read.isQuantumSafe([a.address]), true);
    await a.write.addOwner([key(3), "0x00000000000000000000000000000000000000ff"]);
    assert.equal(await w.hub.read.isQuantumSafe([a.address]), false);
  });

  it("refuses the unregistered, the ownerless and one with an unknown validator", async () => {
    const w = await world();
    const loner = await w.viem.deployContract("AccountStand");
    await loner.write.addOwner([key(1), w.validators[0]]);
    const empty = await w.viem.deployContract("AccountStand");
    await w.registry.write.register([empty.address, true]);
    const odd = await official(w, "0x00000000000000000000000000000000000000ff");
    const none = await official(w, "0x0000000000000000000000000000000000000000");
    for (const x of [loner, empty, odd, none]) assert.equal(await w.hub.read.isQuantumSafe([x.address]), false);
  });

  it("mints with its own badge, sells, and leaves the mark Trusted", async () => {
    const w = await world();
    const a = await official(w);
    const c = await w.launch(await w.openNest(1), { schedule: { passRoot: zeroHash, passStart: 0, badgeStart: 1, publicStart: 0 } });
    const does = (x: ReturnType<typeof w.call>) => a.write.run([x.to, x.data]);
    await w.badge.write.give([a.address]);
    await does(w.call(c, "mint", [1n, { holder: a.address, proof: [], signature: "0x" }]));
    assert.equal(await c.read.historyOf([1n]), TRUSTED);
    await does(w.call(c, "approve", [w.market.address, 1n]));
    await does(w.call(w.market, "list", [c.address, 1n, parseEther("1")]));
    const n = await w.openNest(2);
    await w.market.write.buy([1n, n.address], { account: w.bob.account, value: parseEther("1") });
    assert.equal(await c.read.historyOf([1n]), TRUSTED);
  });
});

describe("Who presses the button", () => {
  it("an ordinary operator breaks the history even between two Nests", async () => {
    const w = await world();
    const c = await w.launch(await w.openNest(1));
    const [a, b] = [await w.openNest(2), await w.openNest(3)];
    await a.run([w.call(c, "mint", [2n, NO_PASS]), w.call(c, "setApprovalForAll", [w.alice.account.address, true])]);
    await c.write.transferFrom([a.address, b.address, 1n], { account: w.alice.account });
    assert.equal(await c.read.historyOf([1n]), BROKEN);
    await a.run([w.call(c, "setApprovalForAll", [b.address, true])]);
    await b.run([w.call(c, "transferFrom", [a.address, b.address, 2n])]);
    assert.equal(await c.read.historyOf([2n]), UNBROKEN);
  });
});

describe("Market, the rest", () => {
  const selling = async (over: object = {}) => {
    const w = await world();
    const c = await w.launch(await w.openNest(1), over);
    const s = await w.openNest(2);
    await s.run([w.call(c, "mint", [1n, NO_PASS]), w.call(c, "approve", [w.market.address, 1n]), w.call(w.market, "list", [c.address, 1n, 1000n])]);
    return { w, c, s };
  };

  it("keeps a sale going when a receiver refuses its OKB, and pays it once later", async () => {
    const w = await world();
    const refuser = await w.viem.deployContract("Refuser");
    const c = await w.launch(await w.openNest(1), { payout: refuser.address });
    const s = await w.openNest(2);
    const b = await w.openNest(3);
    await s.run([w.call(c, "mint", [1n, NO_PASS]), w.call(c, "approve", [w.market.address, 1n]), w.call(w.market, "list", [c.address, 1n, 1000n])]);
    await w.market.write.buy([1n, b.address], { account: w.bob.account, value: 1000n });
    assert.equal(await w.market.read.owed([refuser.address]), 50n);
    await refuser.write.withdraw([w.market.address, b.address]);
    assert.equal(await w.pub.getBalance({ address: b.address }), 50n);
    await refuser.write.withdraw([w.market.address, b.address]);
    assert.equal(await w.pub.getBalance({ address: b.address }), 50n);
    assert.equal(await w.pub.getBalance({ address: w.market.address }), 0n);
  });

  it("ends a listing on cancel, on a new listing and after exactly 60 days", async () => {
    const { w, c, s } = await selling();
    await s.run([w.call(w.market, "list", [c.address, 1n, 2000n])]);
    assert.deepEqual([await w.market.read.isLive([1n]), await w.market.read.isLive([2n])], [false, true]);
    await assert.rejects(s.run([w.call(w.market, "cancel", [1n])]));
    await s.run([w.call(w.market, "cancel", [2n])]);
    assert.equal(await w.market.read.listingOf([c.address, 1n]), 0n);
    await s.run([w.call(w.market, "list", [c.address, 1n, 3000n])]);
    const listed = await w.now();
    await w.networkHelpers.time.increaseTo(listed + 60n * 86400n - 1n);
    assert.equal(await w.market.read.isLive([3n]), true);
    await w.networkHelpers.time.increaseTo(listed + 60n * 86400n);
    assert.equal(await w.market.read.isLive([3n]), false);
  });

  it("does not sell to the seller or to itself", async () => {
    const { w, s } = await selling();
    for (const to of [s.address, w.market.address]) {
      await w.viem.assertions.revertWithCustomError(w.market.write.buy([1n, to], { account: w.bob.account, value: 1000n }), w.market, "BadReceiver");
    }
  });

  it("records the block of every mint, so its signature can be found again", async () => {
    const { w } = await selling();
    const log = await w.hub.read.activity([0n, 10n]);
    const mint = log.find((e) => e.kind === 0)!;
    const block = await w.pub.getBlock({ blockNumber: BigInt(mint.blockNumber), includeTransactions: true });
    assert.ok(block.transactions.some((t) => t.to));
  });
});
