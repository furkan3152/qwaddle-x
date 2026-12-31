/** Turning "do this" into a transaction only the visitor's ML-DSA key could have authorised. */
import { executeDigest, type Call } from "@qwaddle/nest";
import { collectionAbi, marketAbi, nestAbi, nestFactoryAbi } from "@qwaddle/nest/abi";
import { encodeFunctionData, zeroAddress, type Abi, type Address, type Hex } from "viem";
import { getDeployment, reader, waitFor, walletClient, type Wallet } from "./chain";
import { CHAIN_ID, SERVER } from "./config";
import { nestInfo } from "./data";
import { sign, type SavedNest } from "./keys";

export const call = (to: Address, abi: Abi | readonly unknown[], functionName: string, args: readonly unknown[] = [], value = 0n): Call => ({
  to, value, data: encodeFunctionData({ abi: abi as Abi, functionName, args }),
});

export interface Pass {
  holder: Address;
  proof: Hex[];
  signature: Hex;
}
export const NO_PASS: Pass = { holder: zeroAddress, proof: [], signature: "0x" };

export const mintCall = (col: Address, quantity: number, pass: Pass, price: bigint) =>
  call(col, collectionAbi, "mint", [BigInt(quantity), pass], price * BigInt(quantity));
export const sendCall = (col: Address, from: Address, to: Address, id: number) => call(col, collectionAbi, "transferFrom", [from, to, BigInt(id)]);
export const listCalls = (market: Address, col: Address, id: number, price: bigint) => [
  call(col, collectionAbi, "approve", [market, BigInt(id)]),
  call(market, marketAbi, "list", [col, BigInt(id), price]),
];
export const cancelCall = (market: Address, listing: bigint) => call(market, marketAbi, "cancel", [listing]);

export interface Transaction {
  to: Address;
  data: Hex;
  value: bigint;
}

/** Signs a batch in this browser and wraps it in the transaction anyone may send. */
export async function prepare(saved: SavedNest, publicKey: Hex, calls: Call[], value = 0n): Promise<{ tx: Transaction; signedIn: number }> {
  const [{ nests }, info, block] = await Promise.all([
    getDeployment(),
    nestInfo(saved.nest, { main: saved.firstMain, recovery: saved.firstRecovery }),
    reader.getBlock(),
  ]);
  const deadline = block.timestamp + 600n;
  const { sig, ms } = await sign(executeDigest(CHAIN_ID, saved.nest, calls, info.nonce, deadline));
  const tx = info.deployed
    ? { to: saved.nest, value, data: encodeFunctionData({ abi: nestAbi, functionName: "execute", args: [calls, deadline, publicKey, sig] }) }
    : {
        to: nests, value,
        data: encodeFunctionData({
          abi: nestFactoryAbi, functionName: "createAndExecute",
          args: [saved.firstMain, saved.firstRecovery, calls, deadline, publicKey, sig],
        }),
      };
  return { tx, signedIn: ms };
}

/** Our server pays the gas for some actions. Returns null when it will not, and why. */
export async function sponsor(tx: Transaction): Promise<{ hash: Hex } | { refused: string }> {
  if (!SERVER || tx.value !== 0n) return { refused: "" };
  try {
    const r = await fetch(`${SERVER}/send`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ to: tx.to, data: tx.data }) });
    const j = await r.json();
    return r.ok ? { hash: j.hash } : { refused: String(j.error ?? "") };
  } catch {
    return { refused: "" };
  }
}

export async function sendFrom(wallet: Wallet, tx: Transaction): Promise<Hex> {
  const client = await walletClient(wallet);
  // Asked first: a refusal should be a sentence here, not a red warning inside the wallet.
  const gas = await reader.estimateGas({ account: wallet.address, ...tx });
  // The flat part: a mint may also have to draw earlier tokens whose block arrives meanwhile.
  return client.sendTransaction({ ...tx, gas: (gas * 12n) / 10n + 150_000n });
}

export { waitFor };
