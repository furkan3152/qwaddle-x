/** Reading X Layer and, when the visitor wants one, their ordinary wallet. */
import { BaseError, createPublicClient, createWalletClient, custom, http, type Address, type EIP1193Provider, type Hex } from "viem";
import { chain, CHAIN_ID, RPC_URL, type Deployment } from "./config";

export const reader = createPublicClient({
  chain,
  transport: http(RPC_URL, { batch: { wait: 12, batchSize: 40 }, retryCount: 4, retryDelay: 400 }),
  batch: chain.contracts?.multicall3 ? { multicall: { wait: 12, batchSize: 16_384 } } : undefined,
  pollingInterval: 1000,
});

let deployment: Promise<Deployment> | null = null;
export function getDeployment(): Promise<Deployment> {
  deployment ??= fetch(`/deployments/${CHAIN_ID}.json`).then((r) => {
    if (!r.ok || !r.headers.get("content-type")?.includes("json")) throw new Error(`Qwaddle is not deployed on chain ${CHAIN_ID} yet`);
    return r.json();
  });
  deployment.catch(() => (deployment = null));
  return deployment;
}

// ---------------------------------------------------------------- wallet

export interface WalletOption {
  id: string;
  name: string;
  icon?: string;
  provider: EIP1193Provider;
}

/** Wallets installed in this browser (EIP-6963), with window.ethereum as a last resort. */
export function findWallets(): Promise<WalletOption[]> {
  return new Promise((resolve) => {
    const found = new Map<string, WalletOption>();
    const on = (e: Event) => {
      const { info, provider } = (e as CustomEvent).detail;
      found.set(info.rdns, { id: info.rdns, name: info.name, icon: info.icon, provider });
    };
    window.addEventListener("eip6963:announceProvider", on);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    setTimeout(() => {
      window.removeEventListener("eip6963:announceProvider", on);
      const w = window as unknown as { okxwallet?: EIP1193Provider; ethereum?: EIP1193Provider };
      if (!found.size && (w.okxwallet ?? w.ethereum)) {
        found.set("injected", { id: "injected", name: w.okxwallet ? "OKX Wallet" : "Browser wallet", provider: (w.okxwallet ?? w.ethereum)! });
      }
      // OKX Wallet first: it is X Layer's own.
      resolve([...found.values()].sort((a, b) => Number(/okx/i.test(b.name)) - Number(/okx/i.test(a.name))));
    }, 250);
  });
}

export interface Wallet {
  address: Address;
  name: string;
  provider: EIP1193Provider;
}

export async function connect(o: WalletOption): Promise<Wallet> {
  const [address] = (await o.provider.request({ method: "eth_requestAccounts" })) as Address[];
  if (!address) throw new Error("The wallet did not share an account");
  return { address, name: o.name, provider: o.provider };
}

/** A client on X Layer; asks the wallet to switch or add the network first. */
export async function walletClient(w: Wallet) {
  const client = createWalletClient({ account: w.address, chain, transport: custom(w.provider) });
  if ((await client.getChainId()) !== CHAIN_ID) {
    try {
      await client.switchChain({ id: CHAIN_ID });
    } catch (e) {
      if ((e as { code?: number }).code === 4001) throw e;
      await client.addChain({ chain });
      await client.switchChain({ id: CHAIN_ID });
    }
  }
  return client;
}

export async function waitFor(hash: Hex) {
  const receipt = await reader.waitForTransactionReceipt({ hash, timeout: 90_000 });
  if (receipt.status !== "success") throw new Error("The transaction was mined but reverted");
  // The public RPC is many nodes and some lag a block or two. Reading the old state now would show
  // the wrong thing, or sign the next action with a used nonce, so wait until they agree.
  for (let seen = 0, tries = 0; seen < 4 && tries < 40; tries++) {
    seen = (await reader.getBlockNumber({ cacheTime: 0 }).catch(() => 0n)) >= receipt.blockNumber ? seen + 1 : 0;
    if (seen < 4) await new Promise((ok) => setTimeout(ok, seen ? 120 : 400));
  }
  return receipt;
}

/** Whether an account holds this much. Money that just arrived is not on every node yet, so a "no" is asked again. */
export async function holds(address: Address, wei: bigint): Promise<boolean> {
  for (let tries = 0; tries < 6; tries++) {
    if (tries) await new Promise((ok) => setTimeout(ok, 500));
    if ((await reader.getBalance({ address }).catch(() => 0n)) >= wei) return true;
  }
  return false;
}

// ---------------------------------------------------------------- errors

const PLAIN: Record<string, string> = {
  BadSignature: "The Nest did not accept this signature.",
  Expired: "This took too long and expired. Try again.",
  NotOpen: "This mint is not open to you yet.",
  BadPass: "This pass is not valid, or was already used.",
  AccountLimit: "This Nest already minted its share.",
  SoldOut: "Sold out.",
  NotLive: "This listing was just sold, cancelled or moved.",
  NotQuantumSafe: "Only a Nest, or a wallet that switched off its old key, can do this.",
  WrongPayment: "The price changed. Reload and try again.",
  TooEarly: "The waiting time is not over yet.",
};

/** One short sentence for people, never a stack of RPC details. */
export function explain(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e);
  if (/user rejected|user denied|rejected the request|NotAllowedError|timed out or was not allowed/i.test(text) || (e as { code?: number })?.code === 4001) {
    return "Cancelled.";
  }
  const all = e instanceof BaseError ? `${e.message} ${e.walk().message}` : text;
  for (const [name, plain] of Object.entries(PLAIN)) if (new RegExp(`\\b${name}\\b`).test(all)) return plain;
  if (/insufficient funds|exceeds the balance/i.test(all)) return "Not enough OKB for this.";
  if (/fetch failed|HTTP request failed|Failed to fetch|429/i.test(all)) return "X Layer did not answer. Try again in a moment.";
  return e instanceof BaseError ? e.shortMessage : text;
}
