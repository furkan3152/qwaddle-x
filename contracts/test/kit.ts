import { network } from "hardhat";
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import {
  executeDigest, mainInput, mainKeyFrom, ML_DSA_PRECOMPILE, passMessage, recoverDigest, recoveryInput, recoveryKeyFrom,
  signMain, signRecovery, SLH_DSA_PRECOMPILE, verifyMainInput, verifyRecoveryInput, type Call, type MainKey, type RecoveryKey,
} from "@qwaddle/nest";
import { concat, encodeFunctionData, keccak256, parseEther, toHex, zeroAddress, zeroHash, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

export const CHAIN = 31337;
const secret = (n: number) => new Uint8Array(32).fill(n);
const recoveryCache = new Map<number, RecoveryKey>();
export const recoveryKey = (n: number) => {
  if (!recoveryCache.has(n)) recoveryCache.set(n, recoveryKeyFrom(secret(n)));
  return recoveryCache.get(n)!;
};
export const mainKey = (n: number): MainKey => mainKeyFrom(secret(n));

export const NO_PASS = { holder: zeroAddress, proof: [], signature: "0x" } as { holder: Address; proof: Hex[]; signature: Hex };

/** 4 tiny categories are enough: each layer is one flat colour. */
const flat = (colour: number): Hex => toHex(new Uint8Array([255, colour, 255, colour, 255, colour, 255, colour, 4, colour]));

export async function world() {
  const { viem, networkHelpers } = await network.create();
  const [deployer, alice, bob, carol, thief] = await viem.getWalletClients();
  const pub = await viem.getPublicClient();
  const test = await viem.getTestClient();

  const standCode = (await pub.getCode({ address: (await viem.deployContract("PrecompileStand")).address }))!;
  for (const address of [ML_DSA_PRECOMPILE, SLH_DSA_PRECOMPILE]) await test.setCode({ address, bytecode: standCode });
  const register = (to: Address, input: Hex) =>
    deployer.sendTransaction({ to, data: concat([toHex("Regs"), keccak256(input)]) });

  /** Tells the stand about a signature, only if the SDK itself accepts it. */
  const publishMain = async (pk: Hex, sig: Hex, digest: Hex) => {
    const input = mainInput(pk, sig, digest);
    if (verifyMainInput(input)) await register(ML_DSA_PRECOMPILE, input);
  };
  const publishRecovery = async (pk: Hex, sig: Hex, digest: Hex) => {
    const input = recoveryInput(pk, digest, sig);
    if (verifyRecoveryInput(input)) await register(SLH_DSA_PRECOMPILE, input);
  };

  const policy = await viem.deployContract("PolicyStand");
  const badge = await viem.deployContract("BadgeStand");
  const nests = await viem.deployContract("NestFactory");
  const renderer = await viem.deployContract("PixelRenderer");
  const implementation = await viem.deployContract("Collection", [renderer.address]);
  const treasuryKey = mainKey(200);
  await nests.write.create([treasuryKey.id, recoveryKey(201).id]);
  const treasury = await nests.read.nestOf([treasuryKey.id, recoveryKey(201).id]);
  const hub = await viem.deployContract("Qwaddle", [nests.address, policy.address, badge.address, treasury, implementation.address]);
  const market = await viem.getContractAt("Market", await hub.read.market());

  /** An ordinary wallet upgraded the way OKX Wallet does it: EIP-7702 code, and the old key on or off. */
  const upgrade = async (who: Address, off = true) => {
    await test.setCode({ address: who, bytecode: concat(["0xef0100", policy.address]) });
    await policy.write.set([who, off]);
  };

  const now = async () => (await pub.getBlock()).timestamp;

  /** A signed batch for a Nest: everything execute() needs. */
  const signed = async (nest: Address, key: MainKey, calls: Call[], over: { nonce?: bigint; deadline?: bigint } = {}) => {
    const code = await pub.getCode({ address: nest });
    const nonce = over.nonce ?? (code ? await (await viem.getContractAt("Nest", nest)).read.nonce() : 0n);
    const deadline = over.deadline ?? (await now()) + 600n;
    const digest = executeDigest(CHAIN, nest, calls, nonce, deadline);
    const sig = signMain(key, digest);
    await publishMain(key.publicKey, sig, digest);
    return [calls, deadline, key.publicKey, sig] as const;
  };

  const openNest = async (n: number) => {
    const key = mainKey(n);
    const rec = recoveryKey(n);
    await nests.write.create([key.id, rec.id]);
    const address = await nests.read.nestOf([key.id, rec.id]);
    const nest = await viem.getContractAt("Nest", address);
    const run = async (calls: Call[], opts: { value?: bigint; from?: typeof alice } = {}) =>
      nest.write.execute(await signed(address, key, calls), { account: (opts.from ?? alice).account, value: opts.value });
    return { key, rec, address, nest, run };
  };
  type Bird = Awaited<ReturnType<typeof openNest>>;

  const call = (contract: { address: Address; abi: any }, functionName: string, args: unknown[] = [], value = 0n): Call => ({
    to: contract.address,
    value,
    data: encodeFunctionData({ abi: contract.abi, functionName, args }),
  });

  const DEFAULTS = {
    name: "Test Birds", symbol: "TB", description: "Birds for tests", maxSupply: 20, reserve: 2, perAccount: 2, royaltyBps: 500,
    price: 0n, payout: bob.account.address as Address,
    schedule: { passRoot: zeroHash as Hex, passStart: 0, badgeStart: 0, publicStart: 1 },
  };
  const launch = async (creator: Bird, over: Partial<typeof DEFAULTS> = {}, seal = true) => {
    await creator.run([call(hub, "createCollection", [{ ...DEFAULTS, ...over }])]);
    const [address] = await hub.read.collections([0n, 1n]);
    const col = await viem.getContractAt("Collection", address);
    const calls = [
      call(col, "setPalette", ["0xff0000" + "00ff00" + "0000ff"]),
      call(col, "addCategory", ["Body"]),
      call(col, "addTraits", [0n, ["Red", "Green"], [1, 1], [flat(1), flat(2)]]),
      call(col, "addCategory", ["Hat"]),
      call(col, "addTraits", [1n, ["None", "Blue"], [3, 1], [flat(0), flat(3)]]),
    ];
    if (seal) calls.push(call(col, "seal"));
    await creator.run(calls);
    return col;
  };

  const passes = (holders: Address[]) => StandardMerkleTree.of(holders.map((h) => [h]), ["address"]);
  const usePass = async (tree: ReturnType<typeof passes>, holder: ReturnType<typeof privateKeyToAccount>, col: Address, account: Address) => ({
    holder: holder.address,
    proof: tree.getProof([holder.address]) as Hex[],
    signature: await holder.signMessage({ message: { raw: passMessage(CHAIN, col, account) } }),
  });

  return {
    viem, networkHelpers, pub, test, deployer, alice, bob, carol, thief, policy, upgrade, badge, nests, hub, market, treasury, treasuryKey,
    signed, openNest, call, launch, passes, usePass, publishMain, publishRecovery, now,
    signRecovery: async (nest: Address, rec: RecoveryKey, newKey: Hex, nonce: bigint) => {
      const digest = recoverDigest(CHAIN, nest, newKey, nonce);
      const sig = signRecovery(rec, digest);
      await publishRecovery(rec.id, sig, digest);
      return sig;
    },
    freshHolder: () => privateKeyToAccount(generatePrivateKey()),
    okb: parseEther,
  };
}
