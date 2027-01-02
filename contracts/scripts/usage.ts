/**
 * Counts what other people did, from the chain alone, so nobody has to believe our numbers.
 *
 *   npm run usage -- testnet | mainnet
 *
 * Our own Nests and wallets are left out: the ones in the deployment file and the ones listed in
 * contracts/our-accounts.json. A Nest is not a person; one person can open several.
 */
import { readFileSync } from "node:fs";
import { collectionAbi, heistAbi, marketAbi, nestAbi, nestFactoryAbi, qwaddleAbi } from "@qwaddle/nest/abi";
import { createPublicClient, formatEther, http, parseEventLogs, toEventSelector, zeroAddress, type Address, type Hex, type Log } from "viem";

const net = { testnet: { id: 1952, rpc: "https://testrpc.xlayer.tech/terigon" }, mainnet: { id: 196, rpc: "https://rpc.xlayer.tech" } }[process.argv[2] ?? ""];
if (!net) throw new Error("Say which network: testnet or mainnet");
const json = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const at = json(`../../app/public/deployments/${net.id}.json`) as Record<string, Address> & { block: number };
const low = (a: string) => a.toLowerCase();
const record = json("../our-accounts.json")[net.id] as { accounts: string[]; relayedTries: number };
const ours = new Set<string>([at.studio, at.treasury, at.heistNest, at.hatchery, ...record.accounts].filter(Boolean).map(low));
const other = (a: string) => !ours.has(low(a));

const pub = createPublicClient({ transport: http(net.rpc, { retryCount: 6, retryDelay: 500 }) });
const last = await pub.getBlockNumber();

// The RPC answers 100 blocks at a time.
const abi = [...nestFactoryAbi, ...nestAbi, ...qwaddleAbi, ...collectionAbi, ...marketAbi, ...heistAbi].filter((x) => x.type === "event");
const NAMES = ["NestCreated", "Executed", "CollectionCreated", "Transfer", "Listed", "Sold", "Tried"];
const topics = [[...new Set(abi.filter((x) => NAMES.includes(x.name)).map((x) => toEventSelector(x as any)))]] as Hex[][];
const starts: bigint[] = [];
for (let b = BigInt(at.block); b <= last; b += 100n) starts.push(b);
const raw: any[] = [];
await Promise.all(Array.from({ length: 16 }, async () => {
  for (let b = starts.pop(); b !== undefined; b = starts.pop()) {
    const to = b + 99n > last ? last : b + 99n;
    raw.push(...(await pub.request({ method: "eth_getLogs", params: [{ fromBlock: `0x${b.toString(16)}`, toBlock: `0x${to.toString(16)}`, topics }] } as any) as any[]));
  }
}));
raw.sort((a, b) => Number(BigInt(a.blockNumber) - BigInt(b.blockNumber)) || Number(BigInt(a.logIndex) - BigInt(b.logIndex)));
const from = <const A extends readonly unknown[], N extends string>(abi: A, eventName: N, where: (address: string) => boolean) =>
  parseEventLogs({ abi: abi as any, logs: raw as Log[], eventName: eventName as any }).filter((l) => where(low(l.address))) as unknown as (Log & { args: any })[];
const is = (a: Address) => (x: string) => x === low(a);

const nests = new Set(from(nestFactoryAbi, "NestCreated", is(at.nests!)).map((l) => low(l.args.nest)));
const created = from(qwaddleAbi, "CollectionCreated", is(at.qwaddle!));
const collections = new Set(created.map((l) => low(l.args.collection)));
const acted = from(nestAbi, "Executed", (x) => nests.has(x) && other(x));
const mints = from(collectionAbi, "Transfer", (x) => collections.has(x)).filter((l) => l.args.from === zeroAddress && other(l.args.to));
const listed = new Map(from(marketAbi, "Listed", is(at.market!)).map((l) => [l.args.id as bigint, l.args.seller as Address]));
const sales = from(marketAbi, "Sold", is(at.market!)).filter((l) => other(l.args.buyer) && other(l.args.to) && other(listed.get(l.args.id) ?? zeroAddress));
const tries = from(heistAbi, "Tried", is(at.heist!)).filter((l) => other(l.args.thief));

const day = new Map<bigint, string>();
await Promise.all([...new Set(acted.map((l) => BigInt(l.blockNumber!)))].map(async (n) => day.set(n, new Date(Number((await pub.getBlock({ blockNumber: n })).timestamp) * 1000).toISOString().slice(0, 10))));
const days = new Map<string, Set<string>>();
for (const l of acted) {
  const seen = days.get(low(l.address)) ?? new Set<string>();
  days.set(low(l.address), seen.add(day.get(BigInt(l.blockNumber!))!));
}

const rows: [string, string | number][] = [
  ["Nests opened", [...nests].filter(other).length],
  ["Nests that signed something", days.size],
  ["Nests active on two or more days", [...days.values()].filter((x) => x.size > 1).length],
  ["Actions authorised by ML-DSA-65", acted.length],
  ["NFTs minted", mints.length],
  ["Collections launched", created.filter((l) => other(l.args.creator)).length],
  ["Sales", sales.length],
  ["Paid in sales, OKB", formatEther(sales.reduce((n, l) => n + (l.args.price as bigint), 0n))],
  ["Attempts to steal the penguin", tries.length - record.relayedTries],
  ["Addresses that sent them, gas server included", tries.length > record.relayedTries ? new Set(tries.map((l) => low(l.args.thief))).size : 0],
];
console.log(`Qwaddle on ${process.argv[2]}, blocks ${at.block} to ${last}, ${new Date().toISOString().slice(0, 16)} UTC`);
console.log(`Left out: ${ours.size} of our own accounts, ${record.relayedTries} of our own tries that our gas server carried\n`);
for (const [what, n] of rows) console.log(`${what.padEnd(48)}${n}`);
