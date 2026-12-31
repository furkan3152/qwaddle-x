/**
 * Deploys Qwaddle and opens the Genesis collection.
 *
 *   npm run deploy -- local | testnet | mainnet [--confirm]
 *
 * Without --confirm on a real network it only checks, estimates and prints the plan.
 * Every step is written to app/public/deployments/<chain>.json as soon as it is done, so a
 * run that stops half way continues where it stopped.
 *
 * Secrets come from one file outside the repository (QWADDLE_KEYS, default
 * ~/.config/qwaddle/<chain>.json), created on the first run:
 *   deployer   ordinary key that pays the gas and keeps no power afterwards
 *   studio, studioRecovery   32-byte secrets of the Nest that creates Genesis and opens its doors
 *   heist, heistRecovery     32-byte secrets of the Nest that holds the heist's penguin
 *   heistWallet              ordinary key that really opens that Nest; it gets published
 *
 * Money never goes to any of those. TREASURY_KEYS="<main id>,<recovery id>" names the Nest that
 * receives fees and royalties; both ids are public and shown on the "My Nest" page of the site.
 * Outside mainnet it may be left out, and the studio Nest stands in.
 */
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { executeDigest, mainKeyFrom, recoveryKeyFrom, signMain, type Call, type MainKey } from "@qwaddle/nest";
import { collectionAbi, nestAbi, nestFactoryAbi, qwaddleAbi } from "@qwaddle/nest/abi";
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import {
  concat, createPublicClient, createWalletClient, defineChain, encodeFunctionData, formatEther, http, parseEventLogs, toBytes, toHex, zeroAddress, zeroHash,
  type Address, type Hex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const NETS = {
  local: { id: 31337, rpc: "http://127.0.0.1:8546" },
  testnet: { id: 1952, rpc: "https://testrpc.xlayer.tech/terigon" },
  mainnet: { id: 196, rpc: "https://rpc.xlayer.tech" },
} as const;
/** X Layer's own contracts. The badge exists only on mainnet. */
const POLICY = "0x97cfa1f04861fec1d3093caae908261fbe4e61ae" as Address;
const PQSBT = "0xb6cfcef7bfa347e9976d2a22eec6b8e48002db04" as Address;

const name = process.argv[2] as keyof typeof NETS;
const net = NETS[name];
if (!net) throw new Error("Say which network: local, testnet or mainnet");
const confirmed = name === "local" || process.argv.includes("--confirm");
const chain = defineChain({ id: net.id, name, nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 }, rpcUrls: { default: { http: [net.rpc] } } });
const pub = createPublicClient({ chain, transport: http(undefined, { retryCount: 5, retryDelay: 700 }), pollingInterval: 700 });
if ((await pub.getChainId()) !== net.id) throw new Error("The RPC is on another chain");

// ---------------------------------------------------------------- secrets

const keyFile = process.env.QWADDLE_KEYS ?? join(homedir(), ".config", "qwaddle", `${net.id}.json`);
if (!existsSync(keyFile)) {
  mkdirSync(dirname(keyFile), { recursive: true, mode: 0o700 });
  const s = () => toHex(randomBytes(32));
  const fresh = { deployer: generatePrivateKey(), studio: s(), studioRecovery: s(), heist: s(), heistRecovery: s(), heistWallet: generatePrivateKey() };
  writeFileSync(keyFile, JSON.stringify(fresh, null, 2), { mode: 0o600, flag: "wx" });
  console.log(`New keys written to ${keyFile}. Back that file up.`);
}
const secrets = JSON.parse(readFileSync(keyFile, "utf8")) as Record<"deployer" | "studio" | "studioRecovery" | "heist" | "heistRecovery" | "heistWallet", Hex>;
const account = privateKeyToAccount(secrets.deployer);
const wallet = createWalletClient({ account, chain, transport: http() });
const house = { main: mainKeyFrom(toBytes(secrets.studio)), recovery: recoveryKeyFrom(toBytes(secrets.studioRecovery)).id };
const target = { main: mainKeyFrom(toBytes(secrets.heist)), recovery: recoveryKeyFrom(toBytes(secrets.heistRecovery)).id };

// ----------------------------------------------------------------- state

const outFile = new URL(`../../app/public/deployments/${net.id}.json`, import.meta.url);
type State = Partial<Record<"nests" | "renderer" | "implementation" | "qwaddle" | "market" | "studio" | "treasury" | "genesis" | "heistNest" | "heist", Address>> & {
  chainId: number; heistWalletKey?: Hex; heistPublicKey?: Hex; heistOldSignature?: Hex; block?: number; policy?: Address; badge?: Address;
};
let state: State = existsSync(outFile) ? JSON.parse(readFileSync(outFile, "utf8")) : { chainId: net.id };
if (name === "local" && state.nests && !(await pub.getCode({ address: state.nests }))) state = { chainId: net.id };
const save = (x: Partial<State>) => {
  state = { ...state, ...x };
  mkdirSync(new URL(".", outFile), { recursive: true });
  writeFileSync(outFile, JSON.stringify(state, null, 2) + "\n");
};

const artifact = (path: string) => JSON.parse(readFileSync(new URL(`../artifacts/src/${path}.json`, import.meta.url), "utf8"));
let spent = 0n;
const done = async (what: string, hash: Hex) => {
  const r = await pub.waitForTransactionReceipt({ hash, timeout: 120_000 });
  if (r.status !== "success") throw new Error(`${what} reverted: ${hash}`);
  spent += r.gasUsed * r.effectiveGasPrice;
  console.log(`  ${what}  ${hash}  ${r.gasUsed} gas`);
  // The public RPC is many nodes. Go on only when several answers in a row have seen this block.
  for (let seen = 0; name !== "local" && seen < 5; ) {
    await new Promise((ok) => setTimeout(ok, 300));
    seen = (await pub.getBlockNumber({ cacheTime: 0 })) > r.blockNumber + 1n ? seen + 1 : 0;
  }
  return r;
};
const deploy = async (what: keyof State, path: string, args: unknown[] = []) => {
  if (state[what]) return state[what] as Address;
  const { abi, bytecode } = artifact(path);
  const r = await done(String(what), await wallet.deployContract({ abi, bytecode, args }));
  save({ [what]: r.contractAddress, ...(what === "nests" ? { block: Number(r.blockNumber) } : {}) });
  return r.contractAddress!;
};
const call = (to: Address, abi: any, functionName: string, args: unknown[] = [], value = 0n): Call => ({ to, value, data: encodeFunctionData({ abi, functionName, args }) });
const asNest = async (what: string, nest: Address, key: MainKey, calls: Call[], by: typeof wallet = wallet) => {
  const nonce = await pub.readContract({ address: nest, abi: nestAbi, functionName: "nonce" });
  const deadline = (await pub.getBlock()).timestamp + 900n;
  const sig = signMain(key, executeDigest(net.id, nest, calls, nonce, deadline));
  const args = [calls, deadline, key.publicKey, sig] as const;
  const gas = await pub.estimateContractGas({ account: by.account, address: nest, abi: nestAbi, functionName: "execute", args });
  return { receipt: await done(what, await by.writeContract({ address: nest, abi: nestAbi, functionName: "execute", args, gas: (gas * 12n) / 10n })), sig };
};

// ------------------------------------------------------------------ plan

if (name === "local") await pub.request({ method: "hardhat_setBalance" as any, params: [account.address, toHex(10n ** 21n)] as any });
const balance = await pub.getBalance({ address: account.address });
const gasPrice = await pub.getGasPrice();
console.log(`Qwaddle on ${name}, chain ${net.id}\n  pays the gas: ${account.address}, ${formatEther(balance)} OKB\n  gas price: ${formatEther(gasPrice, "gwei")} gwei`);
console.log(`  about 60,000,000 gas in total: ${formatEther(gasPrice * 60_000_000n)} OKB`);
if (name !== "local") {
  const off = await pub.readContract({ address: POLICY, abi: qwaddlePolicy(), functionName: "isEoaSignDisabled", args: [account.address] });
  console.log(`  X Layer's EoaPolicy answers (${off})`);
}
if (!confirmed) {
  console.log("\nNothing was sent. Add --confirm to deploy.");
  process.exit(0);
}
if (balance < gasPrice * 60_000_000n) throw new Error("Not enough OKB on the deployer");

const treasuryKeys = process.env.TREASURY_KEYS?.split(",").map((x) => x.trim() as Hex);
if (treasuryKeys && !(treasuryKeys.length === 2 && treasuryKeys.every((x) => /^0x[0-9a-f]{64}$/i.test(x)))) throw new Error("TREASURY_KEYS must be two 32-byte ids");
if (name === "mainnet" && !treasuryKeys && !state.treasury) throw new Error("Say who receives the fees: TREASURY_KEYS");

// ------------------------------------------------------------- contracts

const nests = await deploy("nests", "pq/NestFactory.sol/NestFactory");
const renderer = await deploy("renderer", "nft/PixelRenderer.sol/PixelRenderer");
const implementation = await deploy("implementation", "nft/Collection.sol/Collection", [renderer]);
const openNest = async (what: "studio" | "treasury" | "heistNest", main: Hex, recovery: Hex, by: typeof wallet = wallet) => {
  if (state[what]) return state[what]!;
  const at = await pub.readContract({ address: nests, abi: nestFactoryAbi, functionName: "nestOf", args: [main, recovery] });
  if (!(await pub.readContract({ address: nests, abi: nestFactoryAbi, functionName: "isNest", args: [at] }))) {
    await done(what, await by.writeContract({ address: nests, abi: nestFactoryAbi, functionName: "create", args: [main, recovery] }));
  }
  save({ [what]: at });
  return at;
};
const studio = await openNest("studio", house.main.id, house.recovery);
const treasury = treasuryKeys ? await openNest("treasury", treasuryKeys[0]!, treasuryKeys[1]!) : studio;
const policy = state.policy ?? (name === "local" ? await deploy("policy", "test/Stands.sol/PolicyStand") : POLICY);
const badge = state.badge ?? (name === "local" ? await deploy("badge", "test/Stands.sol/BadgeStand") : name === "mainnet" ? PQSBT : zeroAddress);
save({ policy, badge });
const hub = await deploy("qwaddle", "Qwaddle.sol/Qwaddle", [nests, policy, badge, treasury, implementation]);
if (!state.market) save({ market: await pub.readContract({ address: hub, abi: qwaddleAbi, functionName: "market" }) });

// --------------------------------------------------------------- genesis

const art = JSON.parse(readFileSync(new URL("../art/genesis.json", import.meta.url), "utf8")) as {
  name: string; symbol: string; description: string; palette: string[]; categories: { name: string; traits: { name: string; weight: number; rle: string }[] }[];
};
const SUPPLY = Number(process.env.GENESIS_SUPPLY ?? 555);
const listFile = process.env.GENESIS_LIST;
const list: Address[] = listFile ? JSON.parse(readFileSync(listFile, "utf8")) : [];
if (!state.genesis) {
  // Opens to PQSBT holders and upgraded wallets at once; invites once a list is set; the public later.
  const config = {
    name: art.name, symbol: art.symbol, description: art.description, maxSupply: SUPPLY, reserve: Math.min(20, Math.floor(SUPPLY / 10)), perAccount: 1,
    royaltyBps: 500, price: 0n, payout: treasury,
    schedule: { passRoot: zeroHash, passStart: 0, badgeStart: 0, publicStart: 0 },
  };
  const { receipt } = await asNest("genesis", studio, house.main, [call(hub, qwaddleAbi, "createCollection", [config])]);
  const [e] = parseEventLogs({ abi: qwaddleAbi, logs: receipt.logs, eventName: "CollectionCreated" });
  save({ genesis: e.args.collection });
}
const genesis = state.genesis!;
if (!(await pub.readContract({ address: genesis, abi: collectionAbi, functionName: "isSealed" }))) {
  const g = (f: string, args: unknown[]) => call(genesis, collectionAbi, f, args);
  if ((await pub.readContract({ address: genesis, abi: collectionAbi, functionName: "palette" })) === "0x") {
    await asNest("palette and layers", studio, house.main, [g("setPalette", [`0x${art.palette.map((c) => c.slice(1)).join("")}`]), ...art.categories.map((c) => g("addCategory", [c.name]))]);
  }
  for (const [i, c] of art.categories.entries()) {
    const have = (await pub.readContract({ address: genesis, abi: collectionAbi, functionName: "category", args: [BigInt(i)] })).traits.length;
    const todo = c.traits.slice(have);
    if (todo.length) await asNest(`art: ${c.name}`, studio, house.main, [g("addTraits", [BigInt(i), todo.map((t) => t.name), todo.map((t) => t.weight), todo.map((t) => `0x${t.rle}`)])]);
  }
  await asNest("sealed", studio, house.main, [g("seal", [])]);
}

// ----------------------------------------------------------------- heist

// The wallet whose key gets published really opens this Nest and pays its gas.
const leaked = createWalletClient({ account: privateKeyToAccount(secrets.heistWallet), chain, transport: http() });
if (!state.heist && (await pub.getBalance({ address: leaked.account.address })) < gasPrice * 1_000_000n) {
  await done("gas for the heist's wallet", await wallet.sendTransaction({ to: leaked.account.address, value: gasPrice * 2_000_000n }));
}
const heistNest = await openNest("heistNest", target.main.id, target.recovery, leaked);
if (!state.heist) {
  let id = 0n;
  for (let i = 1n; i <= BigInt(await pub.readContract({ address: genesis, abi: collectionAbi, functionName: "totalMinted" })); i++) {
    if ((await pub.readContract({ address: genesis, abi: collectionAbi, functionName: "ownerOf", args: [i] })) === heistNest) id = i;
  }
  if (!id) {
    const { receipt } = await asNest("a penguin for the heist", studio, house.main, [call(genesis, collectionAbi, "mintReserve", [1n, heistNest])]);
    id = parseEventLogs({ abi: collectionAbi, logs: receipt.logs, eventName: "Transfer" })[0]!.args.tokenId;
  }
  const { sig } = await asNest("a signature thieves may copy", heistNest, target.main, [], leaked);
  await deploy("heist", "Heist.sol/Heist", [heistNest, genesis, id]);
  save({ heistWalletKey: secrets.heistWallet, heistPublicKey: target.main.publicKey, heistOldSignature: sig });
}

// ----------------------------------------------------------------- doors

const doors = process.env.GENESIS_DOORS; // "badge", "list", "public", comma separated
if (doors) {
  const tree = list.length ? StandardMerkleTree.of(list.map((a) => [a]), ["address"]) : null;
  const old = await pub.readContract({ address: genesis, abi: collectionAbi, functionName: "schedule" });
  const at = (d: string, was: number) => (doors.includes(d) ? was || 1 : 0);
  const schedule = { passRoot: (tree?.root ?? old[0]) as Hex, passStart: at("list", old[1]), badgeStart: at("badge", old[2]), publicStart: at("public", old[3]) };
  if (tree) {
    const parts: Call[] = [call(genesis, collectionAbi, "clearList")];
    for (let i = 0; i < list.length; i += 600) parts.push(call(genesis, collectionAbi, "publishList", [concat(list.slice(i, i + 600))]));
    for (const p of parts) await asNest("the list", studio, house.main, [p]);
  }
  await asNest(`doors open: ${doors}`, studio, house.main, [call(genesis, collectionAbi, "setSchedule", [schedule])]);
}
console.log(`\nDone. Spent ${formatEther(spent)} OKB. Addresses: app/public/deployments/${net.id}.json`);

function qwaddlePolicy() {
  return [{ type: "function", name: "isEoaSignDisabled", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ type: "bool" }] }] as const;
}
