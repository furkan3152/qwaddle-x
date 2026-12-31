/**
 * What an ordinary wallet has already told the world: its public key, in the first transaction it
 * sent. Found with nothing but questions to the public RPC.
 */
import { keccak256, recoverPublicKey, serializeSignature, serializeTransaction, type Address, type Hex, type Transaction } from "viem";
import { publicKeyToAddress } from "viem/accounts";
import { reader } from "./chain";

export interface Revealed { publicKey: Hex; hash: Hex; time: number }

const sentBy = (address: Address, blockNumber: bigint) => reader.getTransactionCount({ address, blockNumber });

/**
 * The block of the first transaction. Longer and longer steps back from today until nothing had
 * been sent yet, because public nodes answer slowly about very old blocks; then eight points at a time.
 */
async function firstBlock(address: Address): Promise<bigint> {
  const now = await reader.getBlockNumber();
  let low = 0n; // nothing sent up to here
  let high = now;
  for (let back = 2_000n; back < now; back *= 8n) {
    if ((await sentBy(address, now - back)) === 0) { low = now - back; break; }
    high = now - back;
  }
  while (high - low > 1n) {
    const step = (high - low) / 9n || 1n;
    const points = Array.from({ length: 8 }, (_, i) => low + step * BigInt(i + 1)).filter((p) => p > low && p < high);
    if (!points.length) points.push(low + 1n);
    const counts = await Promise.all(points.map((p) => sentBy(address, p)));
    const hit = counts.findIndex((c) => c > 0);
    if (hit < 0) low = points.at(-1)!;
    else {
      high = points[hit]!;
      if (hit) low = points[hit - 1]!;
    }
  }
  return high;
}

export async function revealed(address: Address): Promise<Revealed | null> {
  const block = await reader.getBlock({ blockNumber: await firstBlock(address), includeTransactions: true });
  const tx = block.transactions.find((t) => t.from.toLowerCase() === address.toLowerCase());
  if (!tx) return null;
  const publicKey = await keyOf(tx);
  // Only shown if it really belongs to this address.
  if (publicKeyToAddress(publicKey).toLowerCase() !== address.toLowerCase()) return null;
  return { publicKey, hash: tx.hash, time: Number(block.timestamp) };
}

async function keyOf(tx: Transaction): Promise<Hex> {
  const { r, s, v, yParity, typeHex: _t, blockHash: _b, blockNumber: _n, transactionIndex: _i, from: _f, input, to, ...rest } = tx as Transaction & { typeHex: Hex | null };
  const unsigned = { ...rest, data: input, to: to ?? undefined, chainId: tx.chainId ?? undefined } as unknown as Parameters<typeof serializeTransaction>[0];
  if (tx.type === "legacy" && v < 35n) delete (unsigned as { chainId?: number }).chainId;
  const bit = yParity ?? (v >= 35n ? Number((v - 35n) % 2n) : Number(v - 27n));
  return recoverPublicKey({ hash: keccak256(serializeTransaction(unsigned)), signature: serializeSignature({ r, s, yParity: bit }) });
}
