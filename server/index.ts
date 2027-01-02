/**
 * Pays the gas of free mints, market actions and heist attempts, and reveals fresh art. It also
 * carries any other signed Nest action that repays its gas in the same batch, so the owner of a
 * Nest with some OKB never needs an ordinary wallet.
 *
 *   CHAIN_ID       196, 1952 or 31337
 *   GAS_KEY        ordinary private key with a little OKB; never used for anything else. Or:
 *   GAS_SEED       any long random text; the key is made from it, so a host can invent it by itself
 *                  and nobody ever sees it. The address to fill is in /health.
 *   DAILY_OKB      most it may give away in 24 hours (default 0.02), batches that promised to repay
 *                  and failed included; a restart starts the count over,
 *                  so the balance on the key is the real ceiling: keep it small
 *   ALLOW_ORIGIN   the site's origin
 *   HATCH_AFTER    blocks a Genesis penguin has to stay before its chick hatches (default 86400, a day)
 *   JUDGE_PASSES   Genesis mints a day without a post on X, for the hackathon's judges (default 40)
 *   TURNSTILE_SECRET  Cloudflare Turnstile's secret; needed once drop.json names its site key
 *   DATABASE_URL   Postgres on Neon that remembers which X names have minted
 *   PROXIES        how many proxies of ours stand in front (default 0); only the address the
 *                  outermost of them saw is trusted, never what a visitor wrote in the header.
 *                  /health shows what the proxies wrote about you, to work the number out
 */
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { collectionAbi, nestFactoryAbi, qwaddleAbi } from "@qwaddle/nest/abi";
import { concat, createPublicClient, createWalletClient, defineChain, encodeFunctionData, formatEther, http, isAddress, isHex, keccak256, parseEther, toBytes, toHex, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { mainKeyFrom } from "@qwaddle/nest";
import { hatch } from "./hatch.ts";
import { isHuman, once } from "./gate.ts";
import { checkPost, makePass, readPass } from "./quote.ts";
import { judge, Limit, MAX_PAID, mintsFrom, visitor } from "./rules.ts";

const CHAIN_ID = Number(process.env.CHAIN_ID ?? 196);
const RPC = process.env.RPC_URL ?? { 196: "https://rpc.xlayer.tech", 1952: "https://testrpc.xlayer.tech/terigon", 31337: "http://127.0.0.1:8546" }[CHAIN_ID]!;
const ORIGIN = process.env.ALLOW_ORIGIN ?? "*";
const DAILY = parseEther(process.env.DAILY_OKB ?? "0.02");
const MAX_GAS = 1_500_000n;
const MAX_PAID_GAS = 16_000_000n;
const d = JSON.parse(readFileSync(new URL(`../app/public/deployments/${CHAIN_ID}.json`, import.meta.url), "utf8")) as Record<string, Address>;

const chain = defineChain({ id: CHAIN_ID, name: "X Layer", nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const pub = createPublicClient({ chain, transport: http(RPC, { retryCount: 3 }), pollingInterval: 1000 });
if (!process.env.GAS_KEY && (process.env.GAS_SEED?.length ?? 0) < 32) throw new Error("Set GAS_KEY, or GAS_SEED with at least 32 random characters");
const account = privateKeyToAccount((process.env.GAS_KEY as Hex | undefined) ?? keccak256(toHex(process.env.GAS_SEED!)));
const wallet = createWalletClient({ account, chain, transport: http(RPC) });
/** Owns the Chicks collection through a Nest and nothing else; see hatch.ts. */
const hatcher = mainKeyFrom(toBytes(keccak256(toHex(`hatcher ${process.env.GAS_KEY ?? process.env.GAS_SEED}`))));

/** While our post is named there, a Genesis mint needs a pass: one for each X name that quoted it. */
const drop = JSON.parse(readFileSync(new URL("../app/src/lib/drop.json", import.meta.url), "utf8")) as { quote: string; human: string };
const SECRET = process.env.GAS_KEY ?? process.env.GAS_SEED!;
const JUDGE = "judge";
const judges = new Limit(Number(process.env.JUDGE_PASSES ?? 40), 24 * 3_600_000);
const asked = new Limit(12, 10 * 60_000); // posts one visitor may have checked
const judgesHere = new Limit(2, 24 * 3_600_000); // for one visitor
const HUMAN = process.env.TURNSTILE_SECRET;
if (CHAIN_ID === 196 && drop.quote && !(HUMAN && process.env.DATABASE_URL)) throw new Error("Set TURNSTILE_SECRET and DATABASE_URL: the Genesis gate is on");
/** X names that have minted. */
const minted = once(process.env.DATABASE_URL, SECRET);

const places = {
  nests: d.nests!, market: d.market!, heist: d.heist, twin: d.twin, payer: account.address,
  isNest: (a: Address) => pub.readContract({ address: d.nests!, abi: nestFactoryAbi, functionName: "isNest", args: [a] }),
  isCollection: (a: Address) => pub.readContract({ address: d.qwaddle!, abi: qwaddleAbi, functionName: "isCollection", args: [a] }),
};
const HOUR = 3_600_000;
const PROXIES = Number(process.env.PROXIES ?? 0);
if (CHAIN_ID === 196 && !(PROXIES >= 1)) throw new Error("Set PROXIES: behind a host's proxy, all visitors would share one allowance");
const perNest = new Limit(30, 24 * HOUR);
const perPlace = { mint: new Limit(12, 24 * HOUR), action: new Limit(40, 24 * HOUR), heist: new Limit(15, HOUR), twin: new Limit(15, HOUR), paid: new Limit(1500, 24 * HOUR) };
const knocks = new Limit(90, 60_000); // before anything that costs us a question to the chain
/**
 * Shares of the day's money, so that a crowd at one door cannot shut the others. "paid" is money at
 * risk: a batch that repays us can still fail in its block, which undoes the repayment, not the gas.
 */
const SHARE = { mint: 33n, action: 20n, heist: 10n, twin: 5n, reveal: 18n, hatch: 4n, paid: 10n };
type Kind = keyof typeof SHARE;
const spending: { at: number; wei: bigint; kind: Kind }[] = [];
const spentToday = (kind?: Kind) => {
  while (spending.length && Date.now() - spending[0]!.at > 24 * HOUR) spending.shift();
  return spending.reduce((s, x) => (!kind || x.kind === kind ? s + x.wei : s), 0n);
};
const recent = new Limit(1, 10 * 60_000); // the same signed batch is paid for once
/** A Nest with a batch on its way waits for it, since both would carry the same nonce. Whoever had a repaying one fail is out for the day. */
const underway = new Map<string, Promise<void>>();
const failed = new Limit(1, 24 * HOUR);

/** One at a time, so nonces never collide. */
let line: Promise<unknown> = Promise.resolve();
let waiting = 0;
const inLine = <T>(f: () => Promise<T>): Promise<T> => {
  if (waiting >= 100) throw new Error("Slow down a little and try again.");
  waiting++;
  const p = line.then(f, f).finally(() => waiting--);
  line = p.catch(() => {});
  return p;
};
let next = 0;
let sentAt = 0;
/** The public RPC is many nodes and some lag, so the nonce is the higher of theirs and ours. */
async function nonce(): Promise<number> {
  const theirs = await pub.getTransactionCount({ address: account.address, blockTag: "pending" });
  if (Date.now() - sentAt > 60_000) next = 0; // long quiet: whatever we remember is settled or lost
  return Math.max(theirs, next);
}

/** What the chain says it would take. Asked before the line, so a slow or bad batch holds up nobody. */
async function weigh(to: Address, data: Hex) {
  const [estimate, price] = await Promise.all([pub.estimateGas({ account, to, data }), pub.getGasPrice()]); // reverts here if the chain would refuse it
  return { estimate, price };
}

/** `fair` runs once everything else is fine, so a refusal never uses up somebody's allowance. */
const send = ({ estimate, price }: Awaited<ReturnType<typeof weigh>>, to: Address, data: Hex, kind: Kind, repays = 0n, fair: () => void = () => {}) => inLine(async () => {
  if (kind === "paid") {
    if (repays < (estimate * price * 21n) / 20n) throw new Error("The gas price just went up. Try again.");
    if (estimate > MAX_PAID_GAS) throw new Error("Too large for one transaction.");
  }
  // A mint may also have to draw earlier tokens once its block arrives.
  const roomy = (estimate * 12n) / 10n + (kind === "mint" || kind === "paid" ? 200_000n : 0n) + (kind === "reveal" ? 400_000n : 0n);
  const gas = roomy > 16_700_000n ? 16_700_000n : roomy; // the most one transaction may use on newer Ethereum rules
  const cost = gas * price;
  if (kind !== "paid" && gas > (kind === "hatch" ? 5_000_000n : MAX_GAS)) throw new Error("Too large for a free ride.");
  if (spentToday() + cost > DAILY || spentToday(kind) + cost > (DAILY * SHARE[kind]) / 100n) throw new Error("Today's free gas is used up.");
  fair();
  const entry = { at: Date.now(), wei: cost, kind };
  spending.push(entry); // before sending: an unanswered broadcast may still land
  const n = await nonce();
  const hash = await wallet.sendTransaction({ to, data, gas, gasPrice: price, nonce: n });
  next = n + 1;
  sentAt = Date.now();
  return { hash, entry };
});

/**
 * Books what a repaying batch really cost us once its receipt is in. A batch can burn more gas than
 * it was estimated at, or fail and undo its repayment; either way the loss counts, and a large
 * one puts its sender out for the day.
 */
async function settle(hash: Hex, entry: (typeof spending)[number], repays: bigint, who: string[]) {
  try {
    const r = await pub.waitForTransactionReceipt({ hash, timeout: 120_000 });
    const loss = r.gasUsed * r.effectiveGasPrice + BigInt((r as { l1Fee?: bigint | string | null }).l1Fee ?? 0) - (r.status === "success" ? repays : 0n);
    entry.wei = loss > 0n ? loss : 0n;
    // A mint may honestly need a little more than estimated, so only a real gap closes the door.
    if (repays && loss * 5n > repays) for (const x of who) failed.take(x);
  } catch {
    // No answer: it keeps counting in full.
  }
}

const plain = (e: unknown) => {
  const m = e instanceof Error ? e.message : "";
  return /free ride|free gas|pay for|its own gas|gas price|one transaction|Slow down|has already minted|judge passes|not answering right now/.test(m) ? m.split("\n")[0]! : "The chain would refuse this right now.";
};

let balance: { at: number; okb: Promise<string> } = { at: 0, okb: Promise.resolve("") };
createServer(async (req, res) => {
  const say = (code: number, body: unknown) => {
    res.writeHead(code, { "content-type": "application/json", "access-control-allow-origin": ORIGIN, "access-control-allow-headers": "content-type", "cache-control": "no-store", vary: "origin" });
    res.end(JSON.stringify(body));
  };
  try {
    if (req.method === "OPTIONS") return say(204, {});
    if (req.method === "GET" && req.url === "/health") {
      if (Date.now() - balance.at > 10_000) balance = { at: Date.now(), okb: pub.getBalance({ address: account.address }).then(formatEther, () => "unknown") };
      return say(200, { chain: CHAIN_ID, payer: account.address, hatcher: hatcher.id, okb: await balance.okb, spentToday: formatEther(spentToday()), proxies: PROXIES, forwarded: req.headers["x-forwarded-for"] ?? null });
    }
    if (req.method !== "POST" || (req.url !== "/send" && req.url !== "/pass")) return say(404, { error: "Not here" });
    const slow = "Slow down a little and try again.";
    const from = visitor(req.headers["x-forwarded-for"], req.socket.remoteAddress, PROXIES);
    if (!knocks.take(from)) return say(429, { error: slow });
    let body = "";
    for await (const chunk of req) if ((body += chunk).length > 2 * MAX_PAID + 1000) return say(413, { error: "Too large for one transaction." });
    if (req.url === "/pass") {
      const { post, judge: isJudge, human } = JSON.parse(body);
      if (!asked.take(from)) return say(429, { error: slow });
      try {
        if (HUMAN && !(await isHuman(HUMAN, human))) return say(400, { error: "The robot check did not pass. Try it once more." });
        if (isJudge) return say(200, { pass: makePass(SECRET, JUDGE) });
        const { handle } = await checkPost(String(post));
        if (await minted.has(handle)) return say(400, { error: `@${handle} has already minted.` });
        return say(200, { pass: makePass(SECRET, handle), handle });
      } catch (e) {
        return say(400, { error: e instanceof Error ? e.message : "That did not work." });
      }
    }
    const { to, data, pass } = JSON.parse(body);
    if (!isAddress(to) || !isHex(data)) return say(400, { error: "Not a transaction" });
    const v = await judge(to, data, places);
    if (!perPlace[v.kind].take(from)) return say(429, { error: slow });
    const gated = !!drop.quote && !!d.genesis && (v.kind === "mint" || v.kind === "paid") && mintsFrom(to, data, d.genesis, d.nests!);
    const holder = gated ? readPass(SECRET, pass) : null;
    if (gated && !holder) return say(400, { error: "Genesis needs your minter card first: quote our post on X." });
    if (holder && holder !== JUDGE && (await minted.has(holder))) return say(400, { error: `@${holder} has already minted.` });
    if (holder === JUDGE && (judges.full(JUDGE) || judgesHere.full(from))) return say(429, { error: "Today's judge passes are used up." });
    // Priced first: a batch the chain would refuse never holds up the Nest it names.
    const weighed = await weigh(to, data);
    const who = v.kind === "paid" ? [from, v.who] : v.kind === "mint" || v.kind === "action" ? [v.who] : [];
    if (v.kind === "paid" && who.some((x) => failed.full(x))) return say(429, { error: "Your last batch failed, so this wallet-free way is closed until tomorrow. Any wallet can still pay for it." });
    // A launch sends one batch after another, so give the last one a moment to settle.
    await Promise.race([Promise.all(who.map((x) => underway.get(x))), new Promise((ok) => setTimeout(ok, 15_000))]);
    if (who.some((x) => underway.has(x))) return say(429, { error: "Your last one is still on its way. Slow down a little and try again." });
    let release = () => {};
    const mine = new Promise<void>((ok) => { release = ok; }).then(() => { for (const x of who) underway.delete(x); });
    for (const x of who) underway.set(x, mine);
    let held = false;
    try {
      // Taken before sending, so one pass shown twice at once still mints once.
      if (holder === JUDGE) {
        if (!judges.take(JUDGE) || !judgesHere.take(from)) throw new Error("Today's judge passes are used up.");
      } else if (holder && !(held = await minted.take(holder))) throw new Error(`@${holder} has already minted.`);
      const { hash, entry } = await send(weighed, to, data, v.kind, v.repays, () => {
        if (["mint", "action"].includes(v.kind) && !perNest.take(v.who)) throw new Error(slow);
        if (!recent.take(keccak256(concat([to, data])))) throw new Error(slow);
      });
      if (who.length) void settle(hash, entry, v.repays, who).finally(release);
      return say(200, { hash });
    } catch (e) {
      release();
      if (held) await minted.free(holder!).catch(() => {});
      throw e;
    }
  } catch (e) {
    console.warn("refused:", e instanceof Error ? e.message.split("\n")[0]!.slice(0, 200) : e);
    return say(400, { error: plain(e) });
  }
}).listen(Number(process.env.PORT ?? 8787), () => {
  console.log(`Gas server on chain ${CHAIN_ID}, paying from ${account.address}`);
});

/** Reveals waiting art, so nobody has to think about it. */
const revealedAt = new Map<Address, number>();
const perCollection = new Limit(60, 24 * HOUR); // so one busy or hostile collection cannot use up the others' share
async function reveal() {
  const hub = { address: d.qwaddle!, abi: qwaddleAbi } as const;
  const [newest, acts] = await Promise.all([
    pub.readContract({ ...hub, functionName: "collections", args: [0n, 20n] }),
    pub.readContract({ ...hub, functionName: "activity", args: [0n, 100n] }),
  ]);
  // Genesis always, then wherever somebody just minted, however many collections came after it.
  const minted = acts.filter((a) => a.kind === 0).map((a) => a.collection);
  for (const address of new Set([...(d.genesis ? [d.genesis] : []), ...minted, ...newest])) {
    if (Date.now() - (revealedAt.get(address) ?? 0) < 10_000) continue; // the node we ask may not have seen our last one yet
    try {
      const read = { address, abi: collectionAbi } as const;
      const [minted, revealed] = await Promise.all([pub.readContract({ ...read, functionName: "totalMinted" }), pub.readContract({ ...read, functionName: "revealed" })]);
      if (minted <= revealed) continue;
      const [at, block] = await Promise.all([pub.readContract({ ...read, functionName: "drawBlockOf", args: [BigInt(revealed + 1)] }), pub.getBlockNumber({ cacheTime: 0 })]);
      if (block <= at || (address !== d.genesis && !perCollection.take(address))) continue;
      revealedAt.set(address, Date.now());
      const data = encodeFunctionData({ abi: collectionAbi, functionName: "reveal", args: [15n] });
      await send(await weigh(address, data), address, data, "reveal");
    } catch (e) {
      console.error(`reveal ${address}:`, e instanceof Error ? e.message.split("\n")[0] : e);
    }
  }
}
const tick = () => reveal().catch((e) => console.error("reveal:", e instanceof Error ? e.message.split("\n")[0] : e)).finally(() => setTimeout(tick, 3000));
void tick();

/** A few times a day, chicks for the holders who got there since the last time. */
async function hatching() {
  if (!d.chicks || !d.hatchery) return;
  const ours = [d.studio, d.treasury, d.heistNest, d.hatchery].filter((a): a is Address => !!a);
  const h = await hatch(pub, hatcher, { chain: CHAIN_ID, genesis: d.genesis!, chicks: d.chicks, nest: d.hatchery, ours, after: BigInt(process.env.HATCH_AFTER ?? 86_400) });
  if (!h) return;
  await send(await weigh(h.to, h.data), h.to, h.data, "hatch");
  console.log(`chicks for ${h.fresh} more`);
}
const brood = () => hatching().catch((e) => console.error("chicks:", e instanceof Error ? e.message.split("\n")[0] : e)).finally(() => setTimeout(brood, CHAIN_ID === 31337 ? 5_000 : 2 * HOUR));
void brood();
