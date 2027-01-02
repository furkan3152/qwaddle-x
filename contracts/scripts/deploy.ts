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
 * Genesis: GENESIS_SUPPLY (default 1111), GENESIS_LIST (a JSON file of addresses) and
 * GENESIS_DOORS ("badge,list,public"). All doors start closed. A run with GENESIS_DOORS opens the
 * ones it names and closes the others, and can be repeated at any time.
 *
 * Chicks: one free chick per PQSBT, and one for every holder of a Genesis penguin that stayed Unbroken
 * for a day. The gas server adds those holders by itself (server/hatch.ts) once it owns the small Nest
 * that made the collection: run this again with HATCHER=<the id its /health shows>.
 *
 * Money never goes to any of those. TREASURY_KEYS="<main id>,<recovery id>" names the Nest that
 * receives fees and royalties; both ids are public and shown on the "My Nest" page of the site.
 * TREASURY=<address> names an ordinary wallet instead. Either can only receive, and is fixed for ever.
 * Outside mainnet it may be left out, and the studio Nest stands in.
 */
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { executeDigest, mainKeyFrom, recoveryKeyFrom, signMain, type Call, type MainKey } from "@qwaddle/nest";
import { collectionAbi, heistAbi, layersAbi, nestAbi, nestFactoryAbi, qwaddleAbi } from "@qwaddle/nest/abi";
import { ACCOUNT_REGISTRY, EOA_POLICY, ML_DSA_VALIDATORS, PQSBT } from "@qwaddle/nest/xlayer";
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import {
  concat, createPublicClient, getAddress, isAddress, createWalletClient, defineChain, encodeFunctionData, formatEther, http, parseEventLogs, toBytes, toHex, zeroAddress, zeroHash,
  type Address, type Hex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const NETS = {
  local: { id: 31337, rpc: "http://127.0.0.1:8546" },
  testnet: { id: 1952, rpc: "https://testrpc.xlayer.tech/terigon" },
  mainnet: { id: 196, rpc: "https://rpc.xlayer.tech" },
} as const;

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
  const fresh = { deployer: generatePrivateKey(), studio: s(), studioRecovery: s(), heist: s(), heistRecovery: s(), heistWallet: generatePrivateKey(), hatchery: s() };
  writeFileSync(keyFile, JSON.stringify(fresh, null, 2), { mode: 0o600, flag: "wx" });
  console.log(`New keys written to ${keyFile}. Back that file up.`);
}
const secrets = JSON.parse(readFileSync(keyFile, "utf8")) as Record<"deployer" | "studio" | "studioRecovery" | "heist" | "heistRecovery" | "heistWallet" | "hatchery", Hex>;
const account = privateKeyToAccount(secrets.deployer);
const wallet = createWalletClient({ account, chain, transport: http() });
const treasuryKeys = process.env.TREASURY_KEYS?.split(",").map((x) => x.trim() as Hex);
if (treasuryKeys && !(treasuryKeys.length === 2 && treasuryKeys.every((x) => /^0x[0-9a-f]{64}$/i.test(x)))) throw new Error("TREASURY_KEYS must be two 32-byte ids");
const treasuryWallet = process.env.TREASURY as Address | undefined;
if (treasuryWallet && (!isAddress(treasuryWallet) || getAddress(treasuryWallet) !== treasuryWallet)) throw new Error("TREASURY must be an address with its checksum capitals");
if (treasuryKeys && treasuryWallet) throw new Error("Name one: TREASURY_KEYS or TREASURY");
// A treasury Nest's recovery code also recovers our other Nests, so losing this machine loses nothing.
const house = { main: mainKeyFrom(toBytes(secrets.studio)), recovery: treasuryKeys?.[1] ?? recoveryKeyFrom(toBytes(secrets.studioRecovery)).id };
const brood = { main: mainKeyFrom(toBytes(secrets.hatchery)), recovery: house.recovery };
const target = { main: mainKeyFrom(toBytes(secrets.heist)), recovery: recoveryKeyFrom(toBytes(secrets.heistRecovery)).id };

// ----------------------------------------------------------------- state

const outFile = new URL(`../../app/public/deployments/${net.id}.json`, import.meta.url);
type State = Partial<Record<"nests" | "renderer" | "layers" | "gallery" | "remote" | "implementation" | "qwaddle" | "market" | "studio" | "treasury" | "genesis" | "chicks" | "hatchery" | "heistNest" | "heist" | "twin", Address>> & {
  chainId: number; heistWalletKey?: Hex; heistPublicKey?: Hex; heistOldSignature?: Hex; block?: number; policy?: Address; registry?: Address; badge?: Address;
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
  const off = await pub.readContract({ address: EOA_POLICY, abi: qwaddlePolicy(), functionName: "isEoaSignDisabled", args: [account.address] });
  console.log(`  X Layer's EoaPolicy answers (${off})`);
}
if (name === "mainnet" && !treasuryKeys && !treasuryWallet && !state.treasury) throw new Error("Say who receives the fees: TREASURY_KEYS or TREASURY");
if (treasuryKeys) console.log(`  fees will go, for ever, to the Nest made from\n    main key      ${treasuryKeys[0]}\n    recovery key  ${treasuryKeys[1]}\n  Check both, in this order, against My Nest on the site. Its owner must open it once before any door opens.`);
if (treasuryWallet) {
  if (treasuryWallet === account.address) throw new Error("The deployer keeps no role afterwards; name another wallet");
  const code = await pub.getCode({ address: treasuryWallet });
  console.log(`  fees will go, for ever, to the ${code ? "CONTRACT" : "wallet"} ${treasuryWallet}, which has sent ${await pub.getTransactionCount({ address: treasuryWallet })} transactions here`);
}
if (!confirmed) {
  console.log("\nNothing was sent. Add --confirm to deploy.");
  process.exit(0);
}
if (balance < gasPrice * 60_000_000n) throw new Error("Not enough OKB on the deployer");

// ------------------------------------------------------------- contracts

const nests = await deploy("nests", "pq/NestFactory.sol/NestFactory");
const renderer = await deploy("renderer", "art/PixelRenderer.sol/PixelRenderer");
const layers = await deploy("layers", "art/Layers.sol/Layers", [renderer]);
const gallery = await deploy("gallery", "art/Gallery.sol/Gallery", [renderer]);
const remote = await deploy("remote", "art/Remote.sol/Remote");
const implementation = await deploy("implementation", "nft/Collection.sol/Collection", [layers, gallery, remote]);
const openNest = async (what: "studio" | "treasury" | "heistNest" | "hatchery", main: Hex, recovery: Hex, by: typeof wallet = wallet) => {
  if (state[what]) return state[what]!;
  const at = await pub.readContract({ address: nests, abi: nestFactoryAbi, functionName: "nestOf", args: [main, recovery] });
  if (!(await pub.readContract({ address: nests, abi: nestFactoryAbi, functionName: "isNest", args: [at] }))) {
    await done(what, await by.writeContract({ address: nests, abi: nestFactoryAbi, functionName: "create", args: [main, recovery] }));
  }
  save({ [what]: at });
  if (what === "treasury") console.log(`  treasury: ${at}`);
  return at;
};
const studio = await openNest("studio", house.main.id, house.recovery);
const treasury = treasuryKeys ? await openNest("treasury", treasuryKeys[0]!, treasuryKeys[1]!) : state.treasury ?? treasuryWallet ?? studio;
if (treasuryKeys) {
  // It can never be changed, so a resumed run must not quietly use another one.
  const named = await pub.readContract({ address: nests, abi: nestFactoryAbi, functionName: "nestOf", args: [treasuryKeys[0]!, treasuryKeys[1]!] });
  if (named !== treasury) throw new Error(`TREASURY_KEYS name ${named}, but an earlier run used ${treasury}`);
}
if (treasuryWallet) {
  if (treasury !== treasuryWallet) throw new Error(`TREASURY names ${treasuryWallet}, but an earlier run used ${treasury}`);
  save({ treasury });
}
const policy = state.policy ?? (name === "local" ? await deploy("policy", "test/Stands.sol/PolicyStand") : EOA_POLICY);
const registry = state.registry ?? (name === "local" ? await deploy("registry", "test/Stands.sol/RegistryStand") : name === "mainnet" ? ACCOUNT_REGISTRY : zeroAddress);
const badge = state.badge ?? (name === "local" ? await deploy("badge", "test/Stands.sol/BadgeStand") : name === "mainnet" ? PQSBT : zeroAddress);
save({ policy, registry, badge });
const hub = await deploy("qwaddle", "Qwaddle.sol/Qwaddle", [nests, policy, registry, ...ML_DSA_VALIDATORS, badge, treasury, implementation]);
if ((await pub.readContract({ address: hub, abi: qwaddleAbi, functionName: "treasury" })) !== treasury) throw new Error("The hub pays another treasury");
if (!state.market) save({ market: await pub.readContract({ address: hub, abi: qwaddleAbi, functionName: "market" }) });

// --------------------------------------------------------------- genesis

interface ArtFile { name: string; symbol: string; description: string; palette: string[]; categories: { name: string; traits: { name: string; weight: number; rle: string }[] }[] }
const SUPPLY = Number(process.env.GENESIS_SUPPLY ?? 1111);
const listFile = process.env.GENESIS_LIST;
const list: Address[] = listFile ? JSON.parse(readFileSync(listFile, "utf8")) : [];

/** A collection of pixel layers, complete and sealed. Goes on where an earlier run stopped. */
async function launch(key: "genesis" | "chicks", by: Address, signer: MainKey, maxSupply: number, reserve: number, badgeStart: number): Promise<Address> {
  const art = JSON.parse(readFileSync(new URL(`../art/${key}.json`, import.meta.url), "utf8")) as ArtFile;
  if (!state[key]) {
    const config = {
      name: art.name, symbol: art.symbol, description: art.description, link: "", art: 0, shuffled: false, maxSupply, reserve, royaltyBps: 500, payout: treasury,
      terms: { passRoot: zeroHash, passStart: 0, badgeStart, publicStart: 0, perAccount: 1, earlyPrice: 0n, publicPrice: 0n },
    };
    const { receipt } = await asNest(key, by, signer, [call(hub, qwaddleAbi, "createCollection", [config])]);
    const [e] = parseEventLogs({ abi: qwaddleAbi, logs: receipt.logs, eventName: "CollectionCreated" });
    save({ [key]: e.args.collection });
  }
  const at = state[key]!;
  if (await pub.readContract({ address: at, abi: collectionAbi, functionName: "isSealed" })) return at;
  const g = (f: string, args: unknown[]) => call(layers, layersAbi, f, [at, ...args]);
  if ((await pub.readContract({ address: layers, abi: layersAbi, functionName: "paletteOf", args: [at] })) === "0x") {
    await asNest("palette and layers", by, signer, [g("setPalette", [`0x${art.palette.map((c) => c.slice(1)).join("")}`]), ...art.categories.map((c) => g("addCategory", [c.name]))]);
  }
  for (const [i, c] of art.categories.entries()) {
    const have = (await pub.readContract({ address: layers, abi: layersAbi, functionName: "category", args: [at, BigInt(i)] })).traits.length;
    const todo = c.traits.slice(have);
    if (todo.length) await asNest(`art: ${c.name}`, by, signer, [g("addTraits", [BigInt(i), todo.map((t) => t.name), todo.map((t) => t.weight), todo.map((t) => `0x${t.rle}`)])]);
  }
  await asNest("sealed", by, signer, [call(at, collectionAbi, "seal")]);
  return at;
}
/** Publishes who may come through the list door. The door and its root change with the last piece, never before it. */
async function admit(at: Address, who: Address[], terms: Record<string, unknown>) {
  const parts: Call[] = [call(at, collectionAbi, "clearList")];
  for (let i = 0; i < who.length; i += 600) parts.push(call(at, collectionAbi, "publishList", [concat(who.slice(i, i + 600))]));
  parts.push(call(at, collectionAbi, "setTerms", [{ ...terms, passRoot: StandardMerkleTree.of(who.map((a) => [a]), ["address"]).root }]));
  for (let i = 0; i < parts.length; i += 4) await asNest("the list and its door", studio, house.main, parts.slice(i, i + 4));
}
const termsNow = async (at: Address) => {
  const [passRoot, passStart, badgeStart, publicStart, perAccount, earlyPrice, publicPrice] = await pub.readContract({ address: at, abi: collectionAbi, functionName: "terms" });
  return { passRoot, passStart, badgeStart, publicStart, perAccount, earlyPrice, publicPrice };
};

const genesis = await launch("genesis", studio, house.main, SUPPLY, Math.min(20, Math.floor(SUPPLY / 10)), 0);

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

// The same penguin in that ordinary wallet, where the published key is enough.
if (!state.twin) {
  const at = { address: state.heist!, abi: heistAbi } as const;
  await deploy("twin", "Twin.sol/Twin", [leaked.account.address, genesis, await pub.readContract({ ...at, functionName: "tokenId" })]);
}

// ----------------------------------------------------------------- doors

const doors = process.env.GENESIS_DOORS?.split(",").map((x) => x.trim()).filter(Boolean);
if (doors) {
  const unknown = doors.filter((x) => !["badge", "list", "public"].includes(x));
  if (unknown.length) throw new Error(`No such door: ${unknown.join(", ")}`);
  const was = await termsNow(genesis);
  const at = (d: string, before: number) => (doors.includes(d) ? before || 1 : 0);
  const terms = { ...was, passStart: at("list", was.passStart), badgeStart: at("badge", was.badgeStart), publicStart: at("public", was.publicStart) };
  if (list.length) await admit(genesis, list, terms);
  else await asNest(`doors open: ${doors.join(", ") || "none"}`, studio, house.main, [call(genesis, collectionAbi, "setTerms", [terms])]);
}
// ---------------------------------------------------------------- chicks

const hatchery = await openNest("hatchery", brood.main.id, brood.recovery);
const handedOver = (await pub.readContract({ address: hatchery, abi: nestAbi, functionName: "mainKey" })) !== brood.main.id;
if (!handedOver) {
  await launch("chicks", hatchery, brood.main, 2_000, 0, 1); // the badge door is open from the start
  const hatcher = process.env.HATCHER as Hex | undefined;
  if (hatcher && !/^0x[0-9a-f]{64}$/i.test(hatcher)) throw new Error("HATCHER must be a 32-byte id");
  if (hatcher) await asNest("the gas server takes over the chicks", hatchery, brood.main, [call(hatchery, nestAbi, "setMainKey", [hatcher])]);
  else console.log("  chicks: nobody adds holders yet. Run again with HATCHER=<the id the gas server's /health shows>");
}
console.log(`\nDone. Spent ${formatEther(spent)} OKB. Addresses: app/public/deployments/${net.id}.json`);

function qwaddlePolicy() {
  return [{ type: "function", name: "isEoaSignDisabled", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ type: "bool" }] }] as const;
}
