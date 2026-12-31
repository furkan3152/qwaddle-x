/**
 * Runs the real Nest contract against X Layer's real post-quantum precompiles, with eth_call.
 * No wallet, no funds, nothing deployed:  npm run proof  (add "testnet" for the testnet)
 */
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { executeDigest, mainKeyFrom, recoverDigest, recoveryKeyFrom, signMain, signRecovery, type Call } from "@qwaddle/nest";
import { createPublicClient, decodeAbiParameters, encodeDeployData, encodeFunctionData, http, toBytes, toHex, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const testnet = process.argv.includes("testnet");
const chainId = testnet ? 1952 : 196;
const client = createPublicClient({ transport: http(testnet ? "https://testrpc.xlayer.tech/terigon" : "https://rpc.xlayer.tech") });
if ((await client.getChainId()) !== chainId) throw new Error("Unexpected chain");

const artifact = (path: string) => JSON.parse(readFileSync(new URL(`../artifacts/src/${path}`, import.meta.url), "utf8"));
const { abi, bytecode } = artifact("test/LiveProof.sol/LiveProof.json");
const nestAbi = artifact("pq/Nest.sol/Nest.json").abi;
const from = privateKeyToAccount(generatePrivateKey()).address; // unused address: its first contract is always the same
const run = async (steps: Hex[]) => {
  const data = encodeDeployData({ abi, bytecode, args: [main.id, recovery.id, steps] });
  const out = await client.call({ account: from, data, gas: 60_000_000n });
  return decodeAbiParameters(
    [{ type: "address" }, { type: "bool[]" }, { type: "uint256[]" }], out.data!);
};

const main = mainKeyFrom(randomBytes(32));
const thief = mainKeyFrom(randomBytes(32));
const recovery = recoveryKeyFrom(randomBytes(32));
const [nest] = await run([]);

const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
const calls: Call[] = [{ to: "0x000000000000000000000000000000000000dEaD" as Address, value: 0n, data: "0x71776164646c65" }];
const sig = signMain(main, executeDigest(chainId, nest, calls, 0n, deadline));
const altered = toBytes(sig);
altered[1000] ^= 1;
const step = (pk: Hex, s: Hex, c = calls) => encodeFunctionData({ abi: nestAbi, functionName: "execute", args: [c, deadline, pk, s] });
const next = mainKeyFrom(randomBytes(32));
const rescue = encodeFunctionData({
  abi: nestAbi, functionName: "startRecovery", args: [next.id, signRecovery(recovery, recoverDigest(chainId, nest, next.id, 0n))],
});
const wallet = privateKeyToAccount(generatePrivateKey());
const tries: [string, boolean, Hex][] = [
  ["an ordinary wallet signature (ECDSA)", false, step(main.publicKey, await wallet.sign({ hash: executeDigest(chainId, nest, calls, 0n, deadline) }))],
  ["someone else's ML-DSA key", false, step(thief.publicKey, signMain(thief, executeDigest(chainId, nest, calls, 0n, deadline)))],
  ["the right signature with one bit changed", false, step(main.publicKey, toHex(altered))],
  ["the right signature on different calls", false, step(main.publicKey, sig, [{ ...calls[0], value: 1n }])],
  ["the owner's ML-DSA-65 signature", true, step(main.publicKey, sig)],
  ["the same signature a second time", false, step(main.publicKey, sig)],
  ["the SLH-DSA recovery key, starting a recovery", true, rescue],
];
const [, ok, gas] = await run(tries.map((t) => t[2]));

console.log(`X Layer ${testnet ? "testnet" : "mainnet"}, chain ${chainId}, block ${await client.getBlockNumber()}\n`);
let good = true;
tries.forEach(([what, want], i) => {
  good &&= ok[i] === want;
  console.log(`${ok[i] === want ? "ok  " : "FAIL"}  ${ok[i] ? "accepted" : "refused "}  ${what}${ok[i] ? `  (${gas[i]} gas)` : ""}`);
});
if (!good) process.exit(1);
