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
export async function prepare(saved: SavedNest, publicKey: Hex, calls: Call[], nonce?: bigint): Promise<{ tx: Transaction; signedIn: number }> {
  const [{ nests }, info, block] = await Promise.all([
    getDeployment(),
    nestInfo(saved.nest, { main: saved.firstMain, recovery: saved.firstRecovery }),
    reader.getBlock(),
  ]);
  const deadline = block.timestamp + 600n;
  const { sig, ms } = await sign(executeDigest(CHAIN_ID, saved.nest, calls, nonce ?? info.nonce, deadline));
  const data = info.deployed
    ? encodeFunctionData({ abi: nestAbi, functionName: "execute", args: [calls, deadline, publicKey, sig] })
    : encodeFunctionData({ abi: nestFactoryAbi, functionName: "createAndExecute", args: [saved.firstMain, saved.firstRecovery, calls, deadline, publicKey, sig] });
  return { tx: { to: info.deployed ? saved.nest : nests, value: 0n, data }, signedIn: ms };
}

// ------------------------------------------------------- our gas server

let payer: Promise<Address | null> | null = null;
/** The address our server pays gas from; null when it is not answering. */
export function gasPayer(): Promise<Address | null> {
  if (!SERVER) return Promise.resolve(null);
  payer ??= fetch(`${SERVER}/health`).then((r) => r.json()).then((h) => h.payer as Address, () => { payer = null; return null; });
  return payer;
}

/** Called when the page opens, so a sleeping server is awake by the first mint. */
export const wakeServer = () => void gasPayer();

const PASS = "qwaddle:pass";
/** Asks our server to look at a visitor's post on X. Resolves to the name it was posted under. */
export async function earnPass(ask: ({ post: string } | { judge: true }) & { human: string }): Promise<string> {
  const r = await fetch(`${SERVER}/pass`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(ask) })
    .catch(() => { throw new Error("Our server is not answering. Try again in a minute."); });
  const j = (await r.json()) as { pass?: string; handle?: string; error?: string };
  if (!j.pass) throw new Error(j.error ?? "That did not work.");
  localStorage.setItem(PASS, j.pass);
  return j.handle ?? "judge";
}
/** Our server turned the pass down. Nothing else should be tried with it. */
export const passRefused = (why: string) => {
  const no = /minter card first|has already minted|judge passes/.test(why);
  if (no) localStorage.removeItem(PASS);
  return no;
};
export const hasPass = () => !!localStorage.getItem(PASS);

/** Hands a transaction to our server. Resolves to { refused } with the reason when it will not send it. */
export async function sponsor(tx: Transaction): Promise<{ hash: Hex } | { refused: string }> {
  if (!SERVER) return { refused: "" };
  try {
    const r = await fetch(`${SERVER}/send`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ to: tx.to, data: tx.data, pass: localStorage.getItem(PASS) ?? undefined }) });
    const j = await r.json();
    return r.ok ? { hash: j.hash } : { refused: String(j.error ?? "") };
  } catch {
    return { refused: "Our free gas is not answering right now." };
  }
}

/** What our server wants back for carrying a batch of this size, with room for the gas price to move. */
export async function repayment(gas: bigint): Promise<bigint> {
  return (((gas + 40_000n) * 5n) / 4n) * (await reader.getGasPrice());
}

/** The largest batch costs about 0.0004 OKB. A node that names a wild gas price must not empty a Nest. */
const MOST_FEE = 3n * 10n ** 16n;

/**
 * The Nest pays its own way: a last call in the batch gives the server back what the gas costs, so
 * nobody needs an ordinary wallet. The first signature is only used to measure the gas.
 */
export async function prepareSelfPaid(saved: SavedNest, publicKey: Hex, calls: Call[], to: Address, nonce?: bigint) {
  const trial = await prepare(saved, publicKey, calls, nonce);
  const gas = await reader.estimateGas({ account: to, ...trial.tx });
  const fee = await repayment(gas);
  if (fee > MOST_FEE) throw new Error("The network asks for far more gas money than usual, so nothing was signed. Try again later.");
  return { ...(await prepare(saved, publicKey, [...calls, { to, value: fee, data: "0x" }], nonce)), fee };
}

export async function sendFrom(wallet: Wallet, tx: Transaction): Promise<Hex> {
  const client = await walletClient(wallet);
  // Asked first: a refusal should be a sentence here, not a red warning inside the wallet.
  const gas = await reader.estimateGas({ account: wallet.address, ...tx });
  // The flat part: a mint may also have to draw earlier tokens whose block arrives meanwhile.
  return client.sendTransaction({ ...tx, gas: (gas * 12n) / 10n + 200_000n });
}

export { waitFor };
