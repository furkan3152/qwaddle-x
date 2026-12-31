import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { executeDigest, messageDigest, signMain } from "@qwaddle/nest";
import { concat, hashMessage, parseEther, toBytes, toHex, zeroHash } from "viem";
import { CHAIN, mainKey, recoveryKey, world } from "./kit.ts";

const flip = (hex: `0x${string}`, at: number) => {
  const b = toBytes(hex);
  b[at] ^= 1;
  return toHex(b);
};

describe("Nest", () => {
  it("runs a batch its ML-DSA key signed, sent by any wallet", async () => {
    const w = await world();
    const n = await w.openNest(1);
    await w.alice.sendTransaction({ to: n.address, value: parseEther("1") });
    const before = await w.pub.getBalance({ address: w.carol.account.address });
    await n.run([{ to: w.carol.account.address, value: parseEther("0.4"), data: "0x" }], { from: w.thief });
    assert.equal((await w.pub.getBalance({ address: w.carol.account.address })) - before, parseEther("0.4"));
    assert.equal(await n.nest.read.nonce(), 1n);
  });

  it("agrees with the client on every digest", async () => {
    const w = await world();
    const n = await w.openNest(1);
    const calls = [
      { to: w.bob.account.address, value: 5n, data: "0x1234" as const },
      { to: n.address, value: 0n, data: "0x" as const },
    ];
    assert.equal(await n.nest.read.executeDigest([calls, 7n, 99n]), executeDigest(CHAIN, n.address, calls, 7n, 99n));
  });

  it("refuses an ordinary wallet, even the one that opened it", async () => {
    const w = await world();
    const n = await w.openNest(1);
    await w.viem.assertions.revertWithCustomError(n.nest.write.setMainKey([mainKey(9).id], { account: w.deployer.account }), n.nest, "OnlySelf");
    const calls = [{ to: w.thief.account.address, value: 0n, data: "0x" as const }];
    const deadline = (await w.now()) + 600n;
    const ecdsa = await w.deployer.signMessage({ message: { raw: executeDigest(CHAIN, n.address, calls, 0n, deadline) } });
    await w.viem.assertions.revertWithCustomError(
      n.nest.write.execute([calls, deadline, n.key.publicKey, ecdsa]), n.nest, "BadSignature");
  });

  it("refuses another ML-DSA key, an altered signature, altered calls and a replay", async () => {
    const w = await world();
    const n = await w.openNest(1);
    const calls = [{ to: w.bob.account.address, value: 0n, data: "0x" as const }];
    const bad = (args: any) => w.viem.assertions.revertWithCustomError(n.nest.write.execute(args), n.nest, "BadSignature");

    await bad(await w.signed(n.address, mainKey(2), calls));
    const [, deadline, pk, sig] = await w.signed(n.address, n.key, calls);
    await bad([calls, deadline, pk, flip(sig, 0)]);
    await bad([calls, deadline, pk, flip(sig, 3308)]);
    await bad([calls, deadline, flip(pk, 5), sig]);
    await bad([[{ ...calls[0], to: w.thief.account.address }], deadline, pk, sig]);
    await bad([calls, deadline + 1n, pk, sig]);
    await n.nest.write.execute([calls, deadline, pk, sig]);
    await bad([calls, deadline, pk, sig]);
  });

  it("refuses a signature made for another Nest of the same key", async () => {
    const w = await world();
    const a = await w.openNest(1);
    await w.nests.write.create([a.key.id, recoveryKey(5).id]);
    const twin = await w.viem.getContractAt("Nest", await w.nests.read.nestOf([a.key.id, recoveryKey(5).id]));
    const args = await w.signed(a.address, a.key, [{ to: w.bob.account.address, value: 0n, data: "0x" }]);
    await w.viem.assertions.revertWithCustomError(twin.write.execute(args), twin, "BadSignature");
  });

  it("refuses an expired batch and keeps the nonce when a call fails", async () => {
    const w = await world();
    const n = await w.openNest(1);
    const late = await w.signed(n.address, n.key, [], { deadline: (await w.now()) - 1n });
    await w.viem.assertions.revertWithCustomError(n.nest.write.execute(late), n.nest, "Expired");
    await assert.rejects(n.run([{ to: w.bob.account.address, value: 1n, data: "0x" }])); // no funds
    assert.equal(await n.nest.read.nonce(), 0n);
  });

  it("never approves anything on a chain without the precompile", async () => {
    const w = await world();
    const n = await w.openNest(1);
    const args = await w.signed(n.address, n.key, []);
    await w.test.setCode({ address: "0x786c617965720000000000000000000000000100", bytecode: "0x" });
    await w.viem.assertions.revertWithCustomError(n.nest.write.execute(args), n.nest, "BadSignature");
  });

  it("changes its main key and forgets the old one", async () => {
    const w = await world();
    const n = await w.openNest(1);
    await n.run([w.call(n.nest, "setMainKey", [mainKey(7).id])]);
    await assert.rejects(n.run([]));
    await n.nest.write.execute(await w.signed(n.address, mainKey(7), []));
  });

  it("signs messages for other contracts (ERC-1271), bound to itself", async () => {
    const w = await world();
    const n = await w.openNest(1);
    const hash = hashMessage("gm");
    const digest = messageDigest(CHAIN, n.address, hash);
    const sig = signMain(n.key, digest);
    await w.publishMain(n.key.publicKey, sig, digest);
    const full = concat([n.key.publicKey, sig]);
    assert.equal(await n.nest.read.isValidSignature([hash, full]), "0x1626ba7e");
    assert.equal(await n.nest.read.isValidSignature([zeroHash, full]), "0xffffffff");
    assert.equal(await n.nest.read.isValidSignature([hash, "0x1234"]), "0xffffffff");
  });

  it("opens and acts in one transaction, at an address known before", async () => {
    const w = await world();
    const key = mainKey(1);
    const rec = recoveryKey(1);
    const at = await w.nests.read.nestOf([key.id, rec.id]);
    const args = await w.signed(at, key, [{ to: w.bob.account.address, value: 3n, data: "0x" }]);
    // Someone opening the same Nest first changes nothing.
    await w.nests.write.create([key.id, rec.id], { account: w.thief.account });
    await w.nests.write.createAndExecute([key.id, rec.id, ...args], { value: 3n });
    assert.equal(await w.nests.read.isNest([at]), true);
    assert.equal(await w.nests.read.nestCount(), 2n);
  });
});

describe("Recovery with the second, hash-based key", () => {
  it("replaces a lost main key after two days", async () => {
    const w = await world();
    const n = await w.openNest(1);
    const next = mainKey(8);
    const sig = await w.signRecovery(n.address, n.rec, next.id, 0n);
    await n.nest.write.startRecovery([next.id, sig]);
    await w.viem.assertions.revertWithCustomError(n.nest.write.finishRecovery(), n.nest, "TooEarly");
    await w.networkHelpers.time.increase(2 * 86400);
    await n.nest.write.finishRecovery();
    await n.nest.write.execute(await w.signed(n.address, next, []));
    await assert.rejects(n.run([]));
  });

  it("can be cancelled by the main key, and the signature cannot be used again", async () => {
    const w = await world();
    const n = await w.openNest(1);
    const sig = await w.signRecovery(n.address, n.rec, mainKey(8).id, 0n);
    await n.nest.write.startRecovery([mainKey(8).id, sig]);
    await n.run([w.call(n.nest, "cancelRecovery")]);
    await w.networkHelpers.time.increase(3 * 86400);
    await w.viem.assertions.revertWithCustomError(n.nest.write.finishRecovery(), n.nest, "NoRecovery");
    await w.viem.assertions.revertWithCustomError(n.nest.write.startRecovery([mainKey(8).id, sig]), n.nest, "BadSignature");
  });

  it("refuses the wrong recovery key, another target key, and moving anything with it", async () => {
    const w = await world();
    const n = await w.openNest(1);
    const wrong = await w.signRecovery(n.address, recoveryKey(5), mainKey(8).id, 0n);
    await w.viem.assertions.revertWithCustomError(n.nest.write.startRecovery([mainKey(8).id, wrong]), n.nest, "BadSignature");
    const right = await w.signRecovery(n.address, n.rec, mainKey(8).id, 0n);
    await w.viem.assertions.revertWithCustomError(n.nest.write.startRecovery([mainKey(9).id, right]), n.nest, "BadSignature");
    await w.viem.assertions.revertWithCustomError(n.nest.write.setRecoveryKey([zeroHash]), n.nest, "OnlySelf");
  });
});
