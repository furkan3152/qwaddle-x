/** Everything the pages show, read straight from the contracts. No indexer, no backend. */
import { collectionAbi, heistAbi, marketAbi, nestAbi, nestFactoryAbi, qwaddleAbi, twinAbi } from "@qwaddle/nest/abi";
import { zeroAddress, zeroHash, type Address, type Hex } from "viem";
import { getDeployment, reader } from "./chain";
import hidden from "./hidden.json";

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
  link: string;
  royaltyBps: number;
  isSealed: boolean;
  revealed: number;
  terms: Terms;
  isGenesis: boolean;
}
/** Who may mint, from when (seconds, 0 for never) and for how much. */
export interface Terms {
  passRoot: Hex;
  passStart: number;
  badgeStart: number;
  publicStart: number;
  perAccount: number;
  earlyPrice: bigint;
  publicPrice: bigint;
}
/** Who has ever been able to move it: only Nests, X Layer's post-quantum accounts too, or an ordinary key. */
export type History = "unbroken" | "trusted" | "broken";
const HISTORY: History[] = ["unbroken", "trusted", "broken"];
export const historyOf = async (address: Address, id: number): Promise<History> =>
  HISTORY[await reader.readContract({ address, abi: collectionAbi, functionName: "historyOf", args: [BigInt(id)] })]!;

export interface Token {
  id: number;
  owner: Address;
  moves: number;
  history: History;
  seed: Hex | null;
  /** Which copy of finished art it was dealt, from 1; 0 for pixel layers. */
  slot: number;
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
  history: History;
  from: Address;
  to: Address;
  price: bigint;
}

/** Collections this site does not show: copies of others and anything harmful. They still exist on chain. */
const HIDDEN = new Set<string>((hidden as string[]).map((a) => a.toLowerCase()));

export const isZero = (a: string) => /^0x0+$/.test(a);
export const same = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

// ----------------------------------------------------------- collections

const SEEN = new Set<string>();
export async function collection(address: Address): Promise<Collection | null> {
  const d = await getDeployment();
  // Anyone can deploy something that looks like a collection; only the hub knows which are ours.
  if (!SEEN.has(address.toLowerCase())) {
    if (!(await reader.readContract({ address: d.qwaddle, abi: qwaddleAbi, functionName: "isCollection", args: [address] }))) return null;
    SEEN.add(address.toLowerCase());
  }
  const get = <const F extends string>(functionName: F) => reader.readContract({ address, abi: collectionAbi, functionName } as never) as Promise<any>;
  const [name, symbol, description, link, creator, payout, maxSupply, totalMinted, reserve, reserveMinted, royaltyBps, isSealed, revealed, t] = await Promise.all(
    ["name", "symbol", "description", "link", "creator", "payout", "maxSupply", "totalMinted", "reserve", "reserveMinted", "royaltyBps", "isSealed", "revealed", "terms"].map(get));
  return {
    address, name, symbol, description, link, creator, payout, maxSupply, totalMinted, reserve, reserveMinted, royaltyBps, isSealed, revealed,
    terms: { passRoot: t[0], passStart: t[1], badgeStart: t[2], publicStart: t[3], perAccount: t[4], earlyPrice: t[5], publicPrice: t[6] },
    isGenesis: same(d.genesis, address),
  };
}

/** Addresses of collections, newest first, a page at a time and without the hidden ones. */
async function* addresses(most: number) {
  const { qwaddle } = await getDeployment();
  for (let at = 0; at < most; at += 100) {
    const list = await reader.readContract({ address: qwaddle, abi: qwaddleAbi, functionName: "collections", args: [BigInt(at), 100n] });
    for (const a of list) SEEN.add(a.toLowerCase());
    if (list.length) yield list.filter((a) => !HIDDEN.has(a.toLowerCase()));
    if (list.length < 100) return;
  }
}
const ask = (address: Address, functionName: "isSealed" | "creator") => reader.readContract({ address, abi: collectionAbi, functionName } as never) as Promise<unknown>;

/** Genesis, then the newest finished ones. Empty collections cost little to make, so they are passed over, not counted. */
export async function collections(want = 40): Promise<Collection[]> {
  const { genesis } = await getDeployment();
  const found: Address[] = genesis ? [genesis] : [];
  for await (const page of addresses(1000)) {
    const done = await Promise.all(page.map((a) => ask(a, "isSealed")));
    found.push(...page.filter((a, i) => done[i] && !same(a, genesis)));
    if (found.length >= want) break;
  }
  return (await Promise.all(found.slice(0, want).map(collection))).filter((c): c is Collection => !!c);
}

/** Every collection in which this account holds something. */
export async function collectionsOf(who: Address): Promise<Collection[]> {
  const mine: Address[] = [];
  for await (const page of addresses(5000)) {
    const held = await Promise.all(page.map((address) => reader.readContract({ address, abi: collectionAbi, functionName: "balanceOf", args: [who] })));
    mine.push(...page.filter((_, i) => held[i]! > 0n));
  }
  return (await Promise.all(mine.map(collection))).filter((c): c is Collection => !!c);
}

/** Collections this account made, finished or not, among the newest thousand. */
export async function collectionsBy(creator: Address): Promise<Collection[]> {
  const mine: Address[] = [];
  for await (const page of addresses(1000)) {
    const by = await Promise.all(page.map((a) => ask(a, "creator")));
    mine.push(...page.filter((_, i) => same(by[i] as Address, creator)));
  }
  return (await Promise.all(mine.map(collection))).filter((c): c is Collection => !!c);
}

/** Who holds a collection now, each once. */
export const holdersOf = async (col: Collection): Promise<Address[]> => [...new Set((await tokens(col)).map((t) => t.owner))];

/** A collection this creator began under this name and has not finished, if the page closed too early to note its address. */
export async function unfinished(creator: Address, name: string): Promise<Address | null> {
  for await (const page of addresses(100)) {
    for (const a of page) {
      if (await ask(a, "isSealed")) continue;
      const c = same((await ask(a, "creator")) as Address, creator) ? await collection(a) : null;
      if (c?.name === name) return a;
    }
  }
  return null;
}

const PAGE = 500;
export async function tokens(col: Pick<Collection, "address" | "totalMinted">, from = 1, to = col.totalMinted): Promise<Token[]> {
  if (!to || from > to) return [];
  const pages: Promise<Token[]>[] = [];
  for (let a = from; a <= to; a += PAGE) {
    pages.push(
      reader.readContract({ address: col.address, abi: collectionAbi, functionName: "tokens", args: [BigInt(a), BigInt(Math.min(to, a + PAGE - 1))] })
        .then((rows) => rows.map((t, i) => ({ id: a + i, owner: t.owner, moves: t.moves, history: HISTORY[t.history]!, seed: t.seed === zeroHash ? null : t.seed, slot: t.slot }))),
    );
  }
  return (await Promise.all(pages)).flat();
}

// -------------------------------------------------------------- listings

/** The newest live listings. Ones that are over are passed over, so relisting one NFT hides no other. */
export async function listings(want: number): Promise<Listing[]> {
  const { market } = await getDeployment();
  const m = { address: market, abi: marketAbi } as const;
  const n = Number(await reader.readContract({ ...m, functionName: "listingCount" }));
  const found: Listing[] = [];
  for (let top = n; top > Math.max(0, n - 5000) && found.length < want; top -= 200) {
    const ids = Array.from({ length: Math.min(top, 200) }, (_, i) => BigInt(top - i));
    const live = await Promise.all(ids.map((id) => reader.readContract({ ...m, functionName: "isLive", args: [id] })));
    found.push(...(await Promise.all(ids.filter((_, i) => live[i]).map(async (id) => {
      const [col, price, seller, tokenId, time] = await reader.readContract({ ...m, functionName: "listings", args: [id] });
      return { id, collection: col, price, seller, tokenId, time };
    }))));
  }
  return found.slice(0, want);
}

/** Everything for sale in one collection, asked token by token. */
export async function listingsIn(col: Pick<Collection, "address" | "totalMinted">): Promise<Listing[]> {
  const { market } = await getDeployment();
  const step = 50; // small enough for the RPC even when every seller answers as slowly as it may
  const pages = await Promise.all(Array.from({ length: Math.ceil(col.totalMinted / step) }, (_, i) =>
    reader.readContract({ address: market, abi: marketAbi, functionName: "liveIn", args: [col.address, BigInt(i * step + 1), BigInt(Math.min(col.totalMinted, (i + 1) * step))] })));
  return pages.flat().map((l) => ({ id: l.id, collection: col.address, tokenId: l.tokenId, price: l.price, seller: l.seller, time: l.time }));
}

/** The live listing of one token. The market keeps it by token, so an old listing is found too. */
export async function listingFor(collection: Address, tokenId: number): Promise<Listing | null> {
  const { market } = await getDeployment();
  const m = { address: market, abi: marketAbi } as const;
  const id = await reader.readContract({ ...m, functionName: "listingOf", args: [collection, BigInt(tokenId)] });
  if (!id) return null;
  const [live, [, price, seller, , time]] = await Promise.all([
    reader.readContract({ ...m, functionName: "isLive", args: [id] }),
    reader.readContract({ ...m, functionName: "listings", args: [id] }),
  ]);
  return live ? { id, collection, price, seller, tokenId, time } : null;
}

export async function activity(offset = 0, limit = 40): Promise<Activity[]> {
  const { qwaddle } = await getDeployment();
  const rows = await reader.readContract({ address: qwaddle, abi: qwaddleAbi, functionName: "activity", args: [BigInt(offset), BigInt(limit)] });
  return rows.map((r) => ({ ...r, kind: KINDS[r.kind]!, history: HISTORY[r.history]! }));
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

export type Holder = "nest" | "official" | "upgraded" | "ordinary";
/** What kind of key can move what this address holds, right now. */
export async function holderKind(who: Address): Promise<Holder> {
  const d = await getDeployment();
  const [nest, official, upgraded] = await Promise.all([
    reader.readContract({ address: d.nests, abi: nestFactoryAbi, functionName: "isNest", args: [who] }),
    reader.readContract({ address: d.qwaddle, abi: qwaddleAbi, functionName: "isOfficialAccount", args: [who] }),
    reader.readContract({ address: d.qwaddle, abi: qwaddleAbi, functionName: "hasUpgradedWallet", args: [who] }),
  ]);
  return nest ? "nest" : official ? "official" : upgraded ? "upgraded" : "ordinary";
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
  /** The same penguin in the ordinary wallet, and how often the same key took it. */
  twin: { wallet: Address; taken: number } | null;
}
export async function heist(): Promise<HeistState | null> {
  const { heist: address, twin } = await getDeployment();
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
  const t = { address: twin!, abi: twinAbi } as const;
  const [wallet, taken] = twin ? await Promise.all([reader.readContract({ ...t, functionName: "wallet" }), reader.readContract({ ...t, functionName: "taken" })]) : [];
  return {
    twin: wallet ? { wallet, taken: Number(taken) } : null,
    nest, collection: col, tokenId: Number(tokenId), attempts: Number(attempts), byMethod: byMethod.map(Number),
    winner: winner === zeroAddress ? null : winner, prize: await reader.getBalance({ address: nest }), recent: [...recent],
  };
}
