import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { encodeAbiParameters, encodeFunctionData, keccak256, parseAbiParameters, parseEther, zeroHash } from "viem";
import { BROKEN, CHAIN, NO_PASS, TRUSTED, UNBROKEN, mainKey, recoveryKey, world } from "./kit.ts";

describe("Minting", () => {
  it("only a quantum-safe account can mint or launch", async () => {
    const w = await world();
    const c = await w.launch(await w.openNest(1));
    await w.viem.assertions.revertWithCustomError(c.write.mint([1n, NO_PASS], { account: w.alice.account }), c, "NotQuantumSafe");
    const { schedule, perAccount, price, earlyPrice, ...rest } = w.DEFAULTS;
    const cfg = { ...rest, terms: w.terms({ schedule, perAccount, price, earlyPrice }) };
    await w.viem.assertions.revertWithCustomError(w.hub.write.createCollection([cfg]), w.hub, "NotQuantumSafe");
  });

  it("a wallet that switched off its old key mints too, marked Trusted", async () => {
    const w = await world();
    const c = await w.launch(await w.openNest(1));
    await w.upgrade(w.alice.account.address, true);
    await c.write.mint([1n, NO_PASS], { account: w.alice.account });
    assert.equal(await c.read.historyOf([1n]), TRUSTED);
  });

  it("splits mint income between the creator and Qwaddle's own Nest", async () => {
    const w = await world();
    const c = await w.launch(await w.openNest(1), { price: parseEther("1") });
    const n = await w.openNest(2);
    const bob = await w.pub.getBalance({ address: w.bob.account.address });
    await n.run([w.call(c, "mint", [2n, NO_PASS], parseEther("2"))], { value: parseEther("2") });
    assert.equal(await w.pub.getBalance({ address: w.treasury }), parseEther("0.05"));
    assert.equal((await w.pub.getBalance({ address: w.bob.account.address })) - bob, parseEther("1.95"));
    await w.viem.assertions.revertWithCustomError(n.run([w.call(c, "mint", [1n, NO_PASS])]), c, "AccountLimit");
  });

  it("holds the creator's reserve back from the public and caps it at 10%", async () => {
    const w = await world();
    const creator = await w.openNest(1);
    await w.viem.assertions.revertWithCustomError(w.launch(creator, { reserve: 3 }), await w.viem.getContractAt("Collection", w.hub.address), "BadConfig");
    const c = await w.launch(creator, { maxSupply: 10, reserve: 1, perAccount: 10 });
    const n = await w.openNest(2);
    await w.viem.assertions.revertWithCustomError(n.run([w.call(c, "mint", [10n, NO_PASS])]), c, "SoldOut");
    await n.run([w.call(c, "mint", [9n, NO_PASS])]);
    await creator.run([w.call(c, "mintReserve", [1n, n.address])]);
    assert.equal(await c.read.totalMinted(), 10);
    await w.viem.assertions.revertWithCustomError(creator.run([w.call(c, "mintReserve", [1n, n.address])]), c, "SoldOut");
  });

  it("a mint pass works once, only for the account it was signed for", async () => {
    const w = await world();
    const [h1, h2, outsider] = [w.freshHolder(), w.freshHolder(), w.freshHolder()];
    const tree = w.passes([h1.address, h2.address]);
    const c = await w.launch(await w.openNest(1), { schedule: { passRoot: tree.root as `0x${string}`, passStart: 1, badgeStart: 0, publicStart: 0 } });
    const [n, m] = [await w.openNest(2), await w.openNest(3)];
    await w.viem.assertions.revertWithCustomError(n.run([w.call(c, "mint", [1n, NO_PASS])]), c, "NotOpen");
    const pass = await w.usePass(tree, h1, c.address, n.address);
    await w.viem.assertions.revertWithCustomError(m.run([w.call(c, "mint", [1n, pass])]), c, "BadPass"); // copied from the mempool
    await n.run([w.call(c, "mint", [1n, pass])]);
    const again = await w.usePass(tree, h1, c.address, m.address);
    await w.viem.assertions.revertWithCustomError(m.run([w.call(c, "mint", [1n, again])]), c, "BadPass");
    const forged = { ...(await w.usePass(tree, h2, c.address, m.address)), holder: outsider.address };
    await w.viem.assertions.revertWithCustomError(m.run([w.call(c, "mint", [1n, forged])]), c, "BadPass");
  });

  it("lets each badge in early once", async () => {
    const w = await world();
    const c = await w.launch(await w.openNest(1), { schedule: { passRoot: zeroHash, passStart: 0, badgeStart: 1, publicStart: 0 } });
    const [n, m] = [await w.openNest(2), await w.openNest(3)];
    const badge = async (holder: ReturnType<typeof w.freshHolder>, account: `0x${string}`) =>
      ({ ...(await w.usePass(w.passes([holder.address]), holder, c.address, account)), proof: [] });
    const [holder, other] = [w.freshHolder(), w.freshHolder()];
    await w.badge.write.give([holder.address]);
    await w.viem.assertions.revertWithCustomError(n.run([w.call(c, "mint", [1n, NO_PASS])]), c, "NotOpen");
    await w.viem.assertions.revertWithCustomError(n.run([w.call(c, "mint", [1n, await badge(other, n.address)])]), c, "BadPass");
    await n.run([w.call(c, "mint", [1n, await badge(holder, n.address)])]);
    await w.viem.assertions.revertWithCustomError(m.run([w.call(c, "mint", [1n, await badge(holder, m.address)])]), c, "BadPass");
  });

  it("counts an upgraded wallet even though it carries EIP-7702 code, and stops if it switches back", async () => {
    const w = await world();
    const c = await w.launch(await w.openNest(1));
    await w.upgrade(w.alice.account.address, true);
    await w.test.setCode({ address: w.alice.account.address, bytecode: `0xef0100${"7b56bedb1ddc9ff2e78e4d304c77650d2f1f1f72"}` });
    assert.equal(await w.hub.read.isQuantumSafe([w.alice.account.address]), true);
    await w.upgrade(w.alice.account.address, false);
    assert.equal(await w.hub.read.isQuantumSafe([w.alice.account.address]), false);
    assert.equal(await c.read.totalMinted(), 0);
  });

  it("art and terms are frozen once sealed", async () => {
    const w = await world();
    const { schedule, perAccount, price, earlyPrice, ...rest } = w.DEFAULTS;
    const creator = await w.openNest(1);
    const c = await w.launch(creator, {}, false);
    const n = await w.openNest(2);
    await w.viem.assertions.revertWithCustomError(n.run([w.call(c, "mint", [1n, NO_PASS])]), c, "NotSealed");
    await w.viem.assertions.revertWithCustomError(n.run([w.call(c, "seal")]), c, "NotCreator");
    await creator.run([w.call(c, "seal")]);
    await w.viem.assertions.revertWithCustomError(creator.run([w.call(w.layers, "addCategory", [c.address, "Late"])]), w.layers, "IsSealed");
    await w.viem.assertions.revertWithCustomError(c.write.initialize([w.hub.address, w.alice.account.address, { ...rest, terms: w.terms({ schedule, perAccount, price, earlyPrice }) }]), c, "AlreadyInitialized");
  });
});

describe("Art", () => {
  it("is drawn from a block after the mint, then never changes", async () => {
    const w = await world();
    const c = await w.launch(await w.openNest(1));
    const n = await w.openNest(2);
    await n.run([w.call(c, "mint", [1n, NO_PASS])]);
    await w.viem.assertions.revertWithCustomError(c.read.tokenURI([1n]), c, "NotRevealed");
    await w.networkHelpers.mine(2);
    await c.write.reveal([10n]);
    const art = await c.read.tokenURI([1n]);
    const json = JSON.parse(Buffer.from(art.split(",")[1], "base64").toString());
    assert.equal(json.name, "Test Birds #1");
    assert.deepEqual(json.attributes.map((a: any) => a.trait_type), ["Body", "Hat", "Quantum history"]);
    assert.equal(json.attributes[2].value, "Unbroken");
    await w.networkHelpers.mine(300);
    await c.write.reveal([10n]);
    assert.equal(await c.read.tokenURI([1n]), art);
  });

  it("draws again if nobody revealed in time, instead of getting stuck", async () => {
    const w = await world();
    const c = await w.launch(await w.openNest(1));
    const n = await w.openNest(2);
    await n.run([w.call(c, "mint", [2n, NO_PASS])]);
    await w.networkHelpers.mine(9000);
    await c.write.reveal([10n]);
    assert.equal(await c.read.revealed(), 0);
    await w.networkHelpers.mine(2);
    await c.write.reveal([10n]);
    assert.equal(await c.read.revealed(), 2);
  });
});

describe("Quantum history", () => {
  it("survives moves between Nests and breaks for good at an ordinary wallet", async () => {
    const w = await world();
    const c = await w.launch(await w.openNest(1));
    const [a, b] = [await w.openNest(2), await w.openNest(3)];
    await a.run([w.call(c, "mint", [1n, NO_PASS])]);
    await a.run([w.call(c, "transferFrom", [a.address, b.address, 1n])]);
    assert.equal(await c.read.historyOf([1n]), UNBROKEN);
    assert.equal(await c.read.moves([1n]), 1n);
    await b.run([w.call(c, "transferFrom", [b.address, w.alice.account.address, 1n])]);
    assert.equal(await c.read.historyOf([1n]), BROKEN);
    await c.write.transferFrom([w.alice.account.address, a.address, 1n], { account: w.alice.account });
    assert.equal(await c.read.historyOf([1n]), BROKEN);
  });
});

describe("Market", () => {
  const setup = async () => {
    const w = await world();
    const c = await w.launch(await w.openNest(1));
    const seller = await w.openNest(2);
    await seller.run([w.call(c, "mint", [1n, NO_PASS])]);
    const list = (price: bigint) => seller.run([w.call(c, "approve", [w.market.address, 1n]), w.call(w.market, "list", [c.address, 1n, price])]);
    return { w, c, seller, list };
  };

  it("sells from Nest to Nest, paid by an ordinary wallet, history intact", async () => {
    const { w, c, seller, list } = await setup();
    await list(parseEther("2"));
    assert.equal((await c.read.ownerOf([1n])).toLowerCase(), seller.address.toLowerCase()); // still with the seller
    const buyer = await w.openNest(3);
    const bob = await w.pub.getBalance({ address: w.bob.account.address });
    await w.market.write.buy([1n, buyer.address], { account: w.alice.account, value: parseEther("2") });
    assert.equal((await c.read.ownerOf([1n])).toLowerCase(), buyer.address.toLowerCase());
    assert.equal(await w.pub.getBalance({ address: seller.address }), parseEther("1.88")); // 5% royalty, 1% fee
    assert.equal((await w.pub.getBalance({ address: w.bob.account.address })) - bob, parseEther("0.1"));
    assert.equal(await w.pub.getBalance({ address: w.treasury }), parseEther("0.02"));
    assert.equal(await c.read.historyOf([1n]), UNBROKEN);
    assert.equal(await w.hub.read.sales(), 1n);
    assert.equal(await w.hub.read.volume(), parseEther("2"));
    await w.viem.assertions.revertWithCustomError(
      w.market.write.buy([1n, buyer.address], { value: parseEther("2") }), w.market, "NotLive");
  });

  it("opens the buyer's Nest during a first purchase", async () => {
    const { w, c, list } = await setup();
    await list(5n);
    const at = await w.nests.read.nestOf([mainKey(4).id, recoveryKey(4).id]);
    await w.market.write.buyIntoNewNest([1n, mainKey(4).id, recoveryKey(4).id], { account: w.alice.account, value: 5n });
    assert.equal(await c.read.ownerOf([1n]), at);
    assert.equal(await c.read.historyOf([1n]), UNBROKEN);
  });

  it("refuses ordinary sellers, wrong payments and listings of moved NFTs", async () => {
    const { w, c, seller, list } = await setup();
    await list(5n);
    await w.viem.assertions.revertWithCustomError(w.market.write.buy([1n, seller.address], { value: 4n }), w.market, "WrongPayment");
    await w.viem.assertions.revertWithCustomError(w.market.write.cancel([1n], { account: w.thief.account }), w.market, "NotOwner");
    await seller.run([w.call(c, "transferFrom", [seller.address, w.alice.account.address, 1n])]);
    await w.viem.assertions.revertWithCustomError(w.market.write.buy([1n, seller.address], { value: 5n }), w.market, "NotLive");
    await c.write.approve([w.market.address, 1n], { account: w.alice.account });
    await w.viem.assertions.revertWithCustomError(
      w.market.write.list([c.address, 1n, 5n], { account: w.alice.account }), w.market, "NotQuantumSafe");
  });

  it("an old listing stays dead if the NFT comes back", async () => {
    const { w, c, seller, list } = await setup();
    await seller.run([w.call(c, "setApprovalForAll", [w.market.address, true])]);
    await list(5n);
    const b = await w.openNest(3);
    await seller.run([w.call(c, "transferFrom", [seller.address, b.address, 1n])]);
    await b.run([w.call(c, "transferFrom", [b.address, seller.address, 1n])]);
    assert.equal(await w.market.read.isLive([1n]), false);
  });

  it("nobody but our contracts can write the activity log", async () => {
    const { w, c } = await setup();
    await w.viem.assertions.revertWithCustomError(
      w.hub.write.record([4, c.address, 1n, 0, c.address, c.address, 1n]), w.hub, "NotWriter");
    const log = await w.hub.read.activity([0n, 10n]);
    assert.equal(log.length, 1);
    assert.equal(log[0].kind, 0);
  });
});

describe("Heist", () => {
  it("writes down every failed theft and leaves the penguin where it is", async () => {
    const w = await world();
    const c = await w.launch(await w.openNest(1));
    const target = await w.openNest(2);
    await target.run([w.call(c, "mint", [1n, NO_PASS])]);
    const heist = await w.viem.deployContract("Heist", [target.address, c.address, 1n]);
    const grab = [w.call(c, "transferFrom", [target.address, w.thief.account.address, 1n])];
    const own = await w.signed(target.address, mainKey(66), grab);
    await heist.write.attempt([1, ...own], { account: w.thief.account });
    const leaked = await w.alice.signMessage({ message: "the published key" });
    await heist.write.attempt([0, own[0], own[1], target.key.publicKey, leaked], { account: w.thief.account });
    assert.equal(await heist.read.attemptCount(), 2n);
    assert.equal(await heist.read.attemptsOf([w.thief.account.address]), 2n);
    const [last] = await heist.read.attempts([0n, 5n]);
    assert.equal(last.reason, encodeFunctionData({ abi: [{ type: "function", name: "BadSignature", inputs: [], outputs: [], stateMutability: "view" }] }));
    assert.equal((await c.read.ownerOf([1n])).toLowerCase(), target.address.toLowerCase());
  });

  it("the same key really takes the twin in the ordinary wallet, again and again", async () => {
    const w = await world();
    const c = await w.launch(await w.openNest(1));
    await (await w.openNest(2)).run([w.call(c, "mint", [1n, NO_PASS])]);
    await w.networkHelpers.mine(2);
    await c.write.reveal([1n]);
    const home = w.alice.account.address;
    const twin = await w.viem.deployContract("Twin", [home, c.address, 1n]);
    const message = { raw: keccak256(encodeAbiParameters(parseAbiParameters("string, uint256, address, address"), ["Take the twin", BigInt(CHAIN), twin.address, w.thief.account.address])) };
    const signature = await w.alice.signMessage({ message });
    await twin.write.take([w.thief.account.address, signature], { account: w.bob.account }); // anyone may carry it
    await twin.write.transferFrom([home, w.thief.account.address, 1n], { account: w.alice.account }); // or the wallet itself
    assert.equal(await twin.read.taken(), 2n);
    assert.equal((await twin.read.ownerOf([1n])).toLowerCase(), home.toLowerCase()); // back for the next visitor
    assert.equal(await twin.read.tokenURI([1n]), await c.read.tokenURI([1n]));
    const forged = await w.thief.signMessage({ message });
    await w.viem.assertions.revertWithCustomError(twin.write.take([w.thief.account.address, forged]), twin, "BadSignature");
  });

  it("would really hand it over to someone with the real key", async () => {
    const w = await world();
    const c = await w.launch(await w.openNest(1));
    const target = await w.openNest(2);
    await target.run([w.call(c, "mint", [1n, NO_PASS])]);
    const heist = await w.viem.deployContract("Heist", [target.address, c.address, 1n]);
    const args = await w.signed(target.address, target.key, [w.call(c, "transferFrom", [target.address, w.thief.account.address, 1n])]);
    await heist.write.attempt([3, ...args], { account: w.thief.account });
    assert.equal((await heist.read.winner()).toLowerCase(), w.thief.account.address);
    await w.viem.assertions.revertWithCustomError(heist.write.attempt([3, ...args]), heist, "AlreadyStolen");
  });
});
