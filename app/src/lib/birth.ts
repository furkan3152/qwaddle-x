/**
 * The signature an NFT was born with. A Nest's mint carries its ML-DSA-65 key and signature in
 * public, so anyone can take them from the chain and ask X Layer's verifier about them again.
 */
import { executeDigest, ML_DSA_PRECOMPILE, mainInput } from "@qwaddle/nest";
import { collectionAbi, nestAbi, nestFactoryAbi } from "@qwaddle/nest/abi";
import { decodeFunctionData, getAbiItem, parseEventLogs, toBytes, toHex, zeroAddress, type Address, type Hex } from "viem";
import { reader } from "./chain";
import { CHAIN_ID } from "./config";

export interface Birth {
  hash: Hex;
  time: number;
  publicKey: Hex;
  signature: Hex;
  digest: Hex;
}

/** Null when the token was not minted by a Nest's signature, or its block can no longer be read. */
export async function birthOf(collection: Address, tokenId: number): Promise<Birth | null> {
  // Art is drawn from the block after the mint, so the collection knows where to look.
  const drawn = await reader.readContract({ address: collection, abi: collectionAbi, functionName: "drawBlockOf", args: [BigInt(tokenId)] });
  const at = drawn - 1n;
  const [log] = await reader.getLogs({
    address: collection, event: getAbiItem({ abi: collectionAbi, name: "Transfer" }), args: { from: zeroAddress, tokenId: BigInt(tokenId) }, fromBlock: at, toBlock: at,
  });
  if (!log) return null;
  const [tx, receipt, block] = await Promise.all([
    reader.getTransaction({ hash: log.transactionHash }), reader.getTransactionReceipt({ hash: log.transactionHash }), reader.getBlock({ blockNumber: at }),
  ]);
  try {
    const { functionName, args } = decodeFunctionData({ abi: [...nestAbi, ...nestFactoryAbi], data: tx.input });
    if (functionName !== "execute" && functionName !== "createAndExecute") return null;
    const [calls, deadline, publicKey, signature] = (functionName === "execute" ? args : args.slice(2)) as unknown as [{ to: Address; value: bigint; data: Hex }[], bigint, Hex, Hex];
    const [done] = parseEventLogs({ abi: nestAbi, logs: receipt.logs, eventName: "Executed" });
    if (!done) return null;
    return { hash: tx.hash, time: Number(block.timestamp), publicKey, signature, digest: executeDigest(CHAIN_ID, done.address, [...calls], done.args.nonce, deadline) };
  } catch {
    return null; // sent by another kind of account
  }
}

/** X Layer's own answer, from its ML-DSA-65 precompile. */
export async function askXLayer(publicKey: Hex, signature: Hex, digest: Hex): Promise<boolean> {
  const { data } = await reader.call({ to: ML_DSA_PRECOMPILE, data: mainInput(publicKey, signature, digest) });
  return !!data && BigInt(data) === 1n;
}

export function flipBit(signature: Hex, byte: number): Hex {
  const b = toBytes(signature);
  b[byte]! ^= 1;
  return toHex(b);
}
export const byteAt = (h: Hex, i: number) => parseInt(h.slice(2 + i * 2, 4 + i * 2), 16);
