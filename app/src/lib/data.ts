/** Everything the pages show, read straight from the contracts. No indexer, no backend. */
import { collectionAbi, heistAbi, marketAbi, nestAbi, nestFactoryAbi, qwaddleAbi } from "@qwaddle/nest/abi";
import { zeroAddress, zeroHash, type Address, type Hex } from "viem";
import { layerOf, paletteOf, type Schema } from "./art";
import { getDeployment, reader } from "./chain";

export interface Collection {
  address: Address;
  name: string;
  symbol: string;
  description: string;
  creator: Address;
  payout: Address;
  maxSupply: number;
  totalMinted: number;
  reserve: number;
  reserveMinted: number;
  perAccount: number;
  price: bigint;
  royaltyBps: number;
  isSealed: boolean;
  revealed: number;
  schedule: { passRoot: Hex; passStart: number; badgeStart: number; publicStart: number };
  isGenesis: boolean;
}
export interface Token {
  id: number;
  owner: Address;
  moves: number;
  unbroken: boolean;
  seed: Hex | null;
}
export interface Listing {
  id: bigint;
  collection: Address;
  tokenId: number;
  price: bigint;
  seller: Address;
  time: number;
}
export type Kind = "mint" | "transfer" | "list" | "cancel" | "sale";
const KINDS: Kind[] = ["mint", "transfer", "list", "cancel", "sale"];
export interface Activity {
  kind: Kind;
  time: number;
  collection: Address;
  tokenId: number;
  unbroken: boolean;
  from: Address;
  to: Address;
  price: bigint;
}

export const same = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

// ----------------------------------------------------------- collections

export async function collection(address: Address): Promise<Collection | null> {
  const d = await getDeployment();
  const c = { address, abi: collectionAbi } as const;
  if (!(await reader.readContract({ address: d.qwaddle, abi: qwaddleAbi, functionName: "isCollection", args: [address] }))) return null;
  const get = <const F extends string>(functionName: F) => reader.readContract({ ...c, functionName } as never) as Promise<any>;
  const [name, symbol, description, creator, payout, maxSupply, totalMinted, reserve, reserveMinted, perAccount, price, royaltyBps, isSealed, revealed, s] =
    await Promise.all(
      ["name", "symbol", "description", "creator", "payout", "maxSupply", "totalMinted", "reserve", "reserveMinted", "perAccount", "price", "royaltyBps",
        "isSealed", "revealed", "schedule"].map(get));
  return {
    address, name, symbol, description, creator, payout, maxSupply, totalMinted, reserve, reserveMinted, perAccount, price, royaltyBps, isSealed, revealed,
    schedule: { passRoot: s[0], passStart: s[1], badgeStart: s[2], publicStart: s[3] },
    isGenesis: same(d.genesis, address),
  };
}

export async function collections(limit = 60): Promise<Collection[]> {
  const d = await getDeployment();
  const list = await reader.readContract({ address: d.qwaddle, abi: qwaddleAbi, functionName: "collections", args: [0n, BigInt(limit)] });
  const all = (await Promise.all(list.map(collection))).filter((c): c is Collection => !!c && c.isSealed);
  return all.sort((a, b) => Number(b.isGenesis) - Number(a.isGenesis));
}

const schemas = new Map<string, Promise<Schema>>();
/** Palette and layers never change once a collection is sealed, so they are read once. */
export function schema(address: Address): Promise<Schema> {
  const key = address.toLowerCase();
  if (!schemas.has(key)) {
    const c = { address, abi: collectionAbi } as const;
    const load = (async () => {
      const [rgb, n] = await Promise.all([
        reader.readContract({ ...c, functionName: "palette" }),
        reader.readContract({ ...c, functionName: "categoryCount" }),
      ]);
      const categories = await Promise.all(
        Array.from({ length: Number(n) }, async (_, i) => {
          const cat = await reader.readContract({ ...c, functionName: "category", args: [BigInt(i)] });
          const layers = await Promise.all(cat.traits.map((__, t) => reader.readContract({ ...c, functionName: "layer", args: [BigInt(i), BigInt(t)] })));
          return { name: cat.name, totalWeight: cat.totalWeight, traits: cat.traits.map((t, k) => ({ name: t.name, weight: t.weight, layer: layerOf(layers[k]!) })) };
        }),
      );
      return { palette: paletteOf(rgb), categories };
    })();
    load.catch(() => schemas.delete(key));
    schemas.set(key, load);
  }
  return schemas.get(key)!;
}

const PAGE = 500;
export async function tokens(col: Pick<Collection, "address" | "totalMinted">, from = 1, to = col.totalMinted): Promise<Token[]> {
  if (!to || from > to) return [];
  const pages: Promise<Token[]>[] = [];
  for (let a = from; a <= to; a += PAGE) {
    pages.push(
      reader.readContract({ address: col.address, abi: collectionAbi, functionName: "tokens", args: [BigInt(a), BigInt(Math.min(to, a + PAGE - 1))] })
        .then((rows) => rows.map((t, i) => ({ id: a + i, owner: t.owner, moves: t.moves, unbroken: t.unbroken, seed: t.seed === zeroHash ? null : t.seed }))),
    );
  }
  return (await Promise.all(pages)).flat();
}

// -------------------------------------------------------------- listings

/** Live listings, newest first. Old ones are skipped by the contract's own isLive. */
export async function listings(max = 400): Promise<Listing[]> {
  const { market } = await getDeployment();
  const m = { address: market, abi: marketAbi } as const;
  const n = Number(await reader.readContract({ ...m, functionName: "listingCount" }));
  const ids = Array.from({ length: Math.min(n, max) }, (_, i) => BigInt(n - i));
  const rows = await Promise.all(
    ids.map(async (id) => {
      const live = await reader.readContract({ ...m, functionName: "isLive", args: [id] });
      if (!live) return null;
      const [col, price, seller, tokenId, time] = await reader.readContract({ ...m, functionName: "listings", args: [id] });
      return { id, collection: col, price, seller, tokenId, time };
    }),
  );
  return rows.filter((l): l is Listing => !!l);
}

export async function activity(offset = 0, limit = 40): Promise<Activity[]> {
  const { qwaddle } = await getDeployment();
  const rows = await reader.readContract({ address: qwaddle, abi: qwaddleAbi, functionName: "activity", args: [BigInt(offset), BigInt(limit)] });
  return rows.map((r) => ({ ...r, kind: KINDS[r.kind]! }));
}

// ----------------------------------------------------------------- totals

export interface Totals {
  nests: number;
  mints: number;
  sales: number;
  volume: bigint;
  actions: number;
}
export async function totals(): Promise<Totals> {
  const d = await getDeployment();
  const q = { address: d.qwaddle, abi: qwaddleAbi } as const;
  const [nests, mints, sales, volume, actions] = await Promise.all([
    reader.readContract({ address: d.nests, abi: nestFactoryAbi, functionName: "nestCount" }),
    reader.readContract({ ...q, functionName: "mints" }),
    reader.readContract({ ...q, functionName: "sales" }),
    reader.readContract({ ...q, functionName: "volume" }),
    reader.readContract({ ...q, functionName: "activityCount" }),
  ]);
  return { nests: Number(nests), mints: Number(mints), sales: Number(sales), volume, actions: Number(actions) };
}

// ------------------------------------------------------------------ nest

export interface NestInfo {
  address: Address;
  deployed: boolean;
  nonce: bigint;
  recoveryNonce: bigint;
  main: Hex;
  recovery: Hex;
  pendingMain: Hex | null;
  recoveryReadyAt: number;
  balance: bigint;
}
export async function nestAddress(main: Hex, recovery: Hex): Promise<Address> {
  const { nests } = await getDeployment();
  return reader.readContract({ address: nests, abi: nestFactoryAbi, functionName: "nestOf", args: [main, recovery] });
}
export async function nestInfo(address: Address, first: { main: Hex; recovery: Hex }): Promise<NestInfo> {
  const { nests } = await getDeployment();
  const [deployed, balance] = await Promise.all([
    reader.readContract({ address: nests, abi: nestFactoryAbi, functionName: "isNest", args: [address] }),
    reader.getBalance({ address }),
  ]);
  if (!deployed) return { address, deployed, balance, nonce: 0n, recoveryNonce: 0n, ...first, pendingMain: null, recoveryReadyAt: 0 };
  const n = { address, abi: nestAbi } as const;
  const [nonce, recoveryNonce, main, recovery, pending, ready] = await Promise.all([
    reader.readContract({ ...n, functionName: "nonce" }),
    reader.readContract({ ...n, functionName: "recoveryNonce" }),
    reader.readContract({ ...n, functionName: "mainKey" }),
    reader.readContract({ ...n, functionName: "recoveryKey" }),
    reader.readContract({ ...n, functionName: "pendingMainKey" }),
    reader.readContract({ ...n, functionName: "recoveryReadyAt" }),
  ]);
  return { address, deployed, balance, nonce, recoveryNonce, main, recovery, pendingMain: pending === zeroHash ? null : pending, recoveryReadyAt: Number(ready) };
}

export type Holder = "nest" | "upgraded" | "ordinary";
/** What kind of key can move what this address holds, right now. */
export async function holderKind(who: Address): Promise<Holder> {
  const d = await getDeployment();
  const [nest, upgraded] = await Promise.all([
    reader.readContract({ address: d.nests, abi: nestFactoryAbi, functionName: "isNest", args: [who] }),
    reader.readContract({ address: d.qwaddle, abi: qwaddleAbi, functionName: "hasUpgradedWallet", args: [who] }),
  ]);
  return nest ? "nest" : upgraded ? "upgraded" : "ordinary";
}
export async function hasBadge(who: Address) {
  const { qwaddle } = await getDeployment();
  return reader.readContract({ address: qwaddle, abi: qwaddleAbi, functionName: "hasBadge", args: [who] });
}

// ----------------------------------------------------------------- heist

export interface HeistState {
  nest: Address;
  collection: Address;
  tokenId: number;
  attempts: number;
  byMethod: number[];
  winner: Address | null;
  prize: bigint;
  recent: { thief: Address; method: number; time: number; reason: Hex }[];
}
export async function heist(): Promise<HeistState | null> {
  const { heist: address } = await getDeployment();
  if (!address) return null;
  const h = { address, abi: heistAbi } as const;
  const [nest, col, tokenId, attempts, winner, recent, ...byMethod] = await Promise.all([
    reader.readContract({ ...h, functionName: "nest" }),
    reader.readContract({ ...h, functionName: "collection" }),
    reader.readContract({ ...h, functionName: "tokenId" }),
    reader.readContract({ ...h, functionName: "attemptCount" }),
    reader.readContract({ ...h, functionName: "winner" }),
    reader.readContract({ ...h, functionName: "attempts", args: [0n, 8n] }),
    ...[0, 1, 2, 3].map((m) => reader.readContract({ ...h, functionName: "attemptsBy", args: [m] })),
  ]);
  return {
    nest, collection: col, tokenId: Number(tokenId), attempts: Number(attempts), byMethod: byMethod.map(Number),
    winner: winner === zeroAddress ? null : winner, prize: await reader.getBalance({ address: nest }), recent: [...recent],
  };
}
