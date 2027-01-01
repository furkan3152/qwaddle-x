import { defineChain, type Address } from "viem";

const env = import.meta.env;
export const CHAIN_ID = Number(env.VITE_CHAIN_ID || 196);
export const SERVER = (env.VITE_SERVER_URL || "").replace(/\/$/, "");

const KNOWN: Record<number, { name: string; rpc: string; explorer: string | null }> = {
  196: { name: "X Layer", rpc: "https://rpc.xlayer.tech", explorer: "https://web3.okx.com/explorer/x-layer" },
  1952: { name: "X Layer testnet", rpc: "https://testrpc.xlayer.tech/terigon", explorer: "https://web3.okx.com/explorer/xlayer-test" },
  31337: { name: "Local chain", rpc: "http://127.0.0.1:8546", explorer: null },
};
const net = KNOWN[CHAIN_ID];
if (!net) throw new Error(`Unknown chain ${CHAIN_ID}`);

export const RPC_URL = env.VITE_RPC_URL || net.rpc;
export const CHAIN_NAME = net.name;
export const IS_MAINNET = CHAIN_ID === 196;
export const chain = defineChain({
  id: CHAIN_ID,
  name: net.name,
  nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
  rpcUrls: { default: { http: [net.rpc] } },
  blockExplorers: net.explorer ? { default: { name: "OKX Explorer", url: net.explorer } } : undefined,
  contracts: CHAIN_ID === 31337 ? undefined : { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } },
});

export const explorerTx = (hash: string) => (net.explorer ? `${net.explorer}/tx/${hash}` : null);
export const explorerAddress = (a: string) => (net.explorer ? `${net.explorer}/address/${a}` : null);

/** Written by contracts/scripts/deploy.ts, served as a plain file. */
export interface Deployment {
  chainId: number;
  qwaddle: Address;
  nests: Address;
  market: Address;
  layers: Address;
  gallery: Address;
  remote: Address;
  genesis?: Address;
  /** One free for a Genesis penguin that stayed Unbroken for a day. */
  chicks?: Address;
  hatchery?: Address;
  /** Our own Nests, left out of the numbers about other people. */
  studio?: Address;
  treasury?: Address;
  heistNest?: Address;
  heist?: Address;
  /** The same penguin in the ordinary wallet. */
  twin?: Address;
  /** The published private key of the wallet that opened the heist's Nest. */
  heistWalletKey?: `0x${string}`;
  /** Public material of that Nest: its ML-DSA public key and a signature it really made once. */
  heistPublicKey?: `0x${string}`;
  heistOldSignature?: `0x${string}`;
}
