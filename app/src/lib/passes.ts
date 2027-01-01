/**
 * Ways through a collection's early doors.
 *
 * - An invite code is the private key of an address on the collection's list. It can do one
 *   thing: name the Nest that may use that place.
 * - A wallet on the list, or one holding X Layer's PQSBT, signs a message naming the Nest.
 */
import { passMessage } from "@qwaddle/nest";
import { collectionAbi } from "@qwaddle/nest/abi";
import { bytesToHex, createWalletClient, custom, hexToBytes, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { reader, type Wallet } from "./chain";
import { CHAIN_ID } from "./config";
import type { Collection } from "./data";
import { type Pass } from "./nest";

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function keyFromInvite(code: string): Hex | null {
  const body = code.trim().replace(/^.*[?&]invite=/, "").replace(/^Q/, "");
  let n = 0n;
  for (const c of body) {
    const i = B58.indexOf(c);
    if (i < 0) return null;
    n = n * 58n + BigInt(i);
  }
  if (!n || n >= 1n << 256n) return null;
  return bytesToHex(hexToBytes(`0x${n.toString(16).padStart(64, "0")}`));
}

/** The list a creator published on chain: addresses only, so it gives nothing away. */
async function listOf(col: Address): Promise<Address[]> {
  const c = { address: col, abi: collectionAbi } as const;
  const n = Number(await reader.readContract({ ...c, functionName: "listParts" }));
  const parts = await Promise.all(Array.from({ length: n }, (_, i) => reader.readContract({ ...c, functionName: "listPart", args: [BigInt(i)] })));
  return parts.flatMap((p) => p.slice(2).match(/.{40}/g) ?? []).map((a) => `0x${a}` as Address);
}
async function proofFor(col: Collection, holder: Address): Promise<Hex[] | null> {
  const list = await listOf(col.address);
  const at = list.findIndex((a) => a.toLowerCase() === holder.toLowerCase());
  if (at < 0) return null;
  const { StandardMerkleTree } = await import("@openzeppelin/merkle-tree"); // large, and only list holders need it
  const tree = StandardMerkleTree.of(list.map((a) => [a]), ["address"]);
  if (tree.root.toLowerCase() !== col.terms.passRoot.toLowerCase()) return null;
  return tree.getProof(at) as Hex[];
}
const used = (col: Address, holder: Address) => reader.readContract({ address: col, abi: collectionAbi, functionName: "passUsed", args: [holder] });

/** The place an account has on a list under its own name, such as a Nest that held an earlier collection. It signs nothing. */
export async function ownPlace(col: Collection, me: Address): Promise<Pass | null> {
  if (!isOpen(col.terms.passStart)) return null;
  const proof = await proofFor(col, me);
  return proof && !(await used(col.address, me)) ? { holder: me, proof, signature: "0x" } : null;
}

export async function passFromInvite(col: Collection, nest: Address, code: string): Promise<Pass> {
  const key = keyFromInvite(code);
  if (!key) throw new Error("That is not an invite code");
  const holder = privateKeyToAccount(key);
  const proof = await proofFor(col, holder.address);
  if (!proof) throw new Error("This invite is not on the list");
  if (await used(col.address, holder.address)) throw new Error("This invite was already used");
  return { holder: holder.address, proof, signature: await holder.signMessage({ message: { raw: passMessage(CHAIN_ID, col.address, nest) } }) };
}

export async function passFromWallet(col: Collection, nest: Address, wallet: Wallet & { badge: boolean }): Promise<Pass> {
  const proof = await proofFor(col, wallet.address);
  if (!proof && !wallet.badge) throw new Error("This wallet is not on the list and has no PQSBT");
  if (await used(col.address, wallet.address)) throw new Error("This wallet already used its place");
  if (nest === wallet.address) return { holder: wallet.address, proof: proof ?? [], signature: "0x" }; // it mints for itself
  const client = createWalletClient({ account: wallet.address, transport: custom(wallet.provider) });
  const signature = await client.signMessage({ message: { raw: passMessage(CHAIN_ID, col.address, nest) } });
  return { holder: wallet.address, proof: proof ?? [], signature };
}

export type Door = "public" | "early" | "soon" | "closed";
export const isOpen = (start: number, now = Date.now() / 1000) => start !== 0 && now >= start;
export function door(col: Collection): Door {
  const { passStart, badgeStart, publicStart } = col.terms;
  if (isOpen(publicStart)) return "public";
  if (isOpen(passStart) || isOpen(badgeStart)) return "early";
  return passStart || badgeStart || publicStart ? "soon" : "closed";
}
