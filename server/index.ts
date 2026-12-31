/**
 * Pays the gas of free mints, market actions and heist attempts, and reveals fresh art.
 *
 *   CHAIN_ID       196, 1952 or 31337
 *   GAS_KEY        ordinary private key with a little OKB; never used for anything else
 *   DAILY_OKB      most it may spend in 24 hours (default 0.02)
 *   ALLOW_ORIGIN   the site's origin
 */
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { collectionAbi, nestFactoryAbi, qwaddleAbi } from "@qwaddle/nest/abi";
import { createPublicClient, createWalletClient, defineChain, encodeFunctionData, formatEther, http, isAddress, isHex, parseEther, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { judge, Limit } from "./rules.ts";

const CHAIN_ID = Number(process.env.CHAIN_ID ?? 196);
const RPC = process.env.RPC_URL ?? { 196: "https://rpc.xlayer.tech", 1952: "https://testrpc.xlayer.tech/terigon", 31337: "http://127.0.0.1:8546" }[CHAIN_ID]!;
const ORIGIN = process.env.ALLOW_ORIGIN ?? "*";
const DAILY = parseEther(process.env.DAILY_OKB ?? "0.02");
const MAX_GAS = 1_500_000n;
const d = JSON.parse(readFileSync(new URL(`../app/public/deployments/${CHAIN_ID}.json`, import.meta.url), "utf8")) as Record<string, Address>;

const chain = defineChain({ id: CHAIN_ID, name: "X Layer", nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const pub = createPublicClient({ chain, transport: http(RPC, { retryCount: 3 }), pollingInterval: 1000 });
const account = privateKeyToAccount(process.env.GAS_KEY as Hex);
const wallet = createWalletClient({ account, chain, transport: http(RPC) });

const places = {
  nests: d.nests!, market: d.market!, heist: d.heist,
  isNest: (a: Address) => pub.readContract({ address: d.nests!, abi: nestFactoryAbi, functionName: "isNest", args: [a] }),
  isCollection: (a: Address) => pub.readContract({ address: d.qwaddle!, abi: qwaddleAbi, functionName: "isCollection", args: [a] }),
};
const HOUR = 3_600_000;
const perNest = new Limit(30, 24 * HOUR);
const perPlace = { mint: new Limit(5, 24 * HOUR), action: new Limit(40, 24 * HOUR), heist: new Limit(12, HOUR) };
const spending: { at: number; wei: bigint }[] = [];
const spentToday = () => {
  while (spending.length && Date.now() - spending[0]!.at > 24 * HOUR) spending.shift();
  return spending.reduce((s, x) => s + x.wei, 0n);
};

/** One at a time, so nonces never collide. */
let line: Promise<unknown> = Promise.resolve();
const inLine = <T>(f: () => Promise<T>): Promise<T> => {
  const p = line.then(f, f);
  line = p.catch(() => {});
  return p;
};
const send = (to: Address, data: Hex) => inLine(async () => {
  const gas = ((await pub.estimateGas({ account, to, data })) * 12n) / 10n; // reverts here if the chain would refuse it
  if (gas > MAX_GAS) throw new Error("Too large for a free ride. Your wallet can send it.");
  const cost = gas * (await pub.getGasPrice());
  if (spentToday() + cost > DAILY) throw new Error("Today's free gas is used up. Your wallet can send it.");
  const hash = await wallet.sendTransaction({ to, data, gas, nonce: await pub.getTransactionCount({ address: account.address, blockTag: "pending" }) });
  spending.push({ at: Date.now(), wei: cost });
  return hash;
});

const plain = (e: unknown) => {
  const m = e instanceof Error ? e.message : "";
  return /free ride|free gas|pay for|own wallet|Slow down/.test(m) ? m.split("\n")[0]! : "The chain would refuse this right now.";
};

createServer(async (req, res) => {
  const say = (code: number, body: unknown) => {
    res.writeHead(code, { "content-type": "application/json", "access-control-allow-origin": ORIGIN, "access-control-allow-headers": "content-type", "cache-control": "no-store", vary: "origin" });
    res.end(JSON.stringify(body));
  };
  try {
    if (req.method === "OPTIONS") return say(204, {});
    if (req.method === "GET" && req.url === "/health") {
      return say(200, { chain: CHAIN_ID, payer: account.address, okb: formatEther(await pub.getBalance({ address: account.address })), spentToday: formatEther(spentToday()) });
    }
    if (req.method !== "POST" || req.url !== "/send") return say(404, { error: "Not here" });
    let body = "";
    for await (const chunk of req) if ((body += chunk).length > 60_000) return say(413, { error: "Too large for a free ride. Your wallet can send it." });
    const { to, data } = JSON.parse(body);
    if (!isAddress(to) || !isHex(data)) return say(400, { error: "Not a transaction" });
    const v = await judge(to, data, places);
    const from = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress).split(",")[0]!.trim();
    if (!perPlace[v.kind].take(from) || (v.kind !== "heist" && !perNest.take(v.who))) return say(429, { error: "Slow down a little, or let your wallet send it." });
    return say(200, { hash: await send(to, data) });
  } catch (e) {
    return say(400, { error: plain(e) });
  }
}).listen(Number(process.env.PORT ?? 8787), () => console.log(`Gas server on chain ${CHAIN_ID}, paying from ${account.address}`));

/** Reveals waiting art, so nobody has to think about it. */
async function reveal() {
  const n = await pub.readContract({ address: d.qwaddle!, abi: qwaddleAbi, functionName: "collections", args: [0n, 40n] });
  for (const address of n) {
    const [minted, revealed] = await Promise.all([
      pub.readContract({ address, abi: collectionAbi, functionName: "totalMinted" }),
      pub.readContract({ address, abi: collectionAbi, functionName: "revealed" }),
    ]);
    if (minted > revealed) await send(address, encodeFunctionData({ abi: collectionAbi, functionName: "reveal", args: [25n] }));
  }
}
const tick = () => reveal().catch((e) => console.error("reveal:", e instanceof Error ? e.message.split("\n")[0] : e)).finally(() => setTimeout(tick, 4000));
void tick();
