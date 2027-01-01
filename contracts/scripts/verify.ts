/**
 * Publishes the source of every deployed contract on Sourcify, which anyone can check without
 * trusting us: it compiles the files again and compares the result with what is on chain.
 *
 *   npm run verify -- testnet | mainnet
 *
 * Needs no key. Build first; the compiler input comes from contracts/artifacts/build-info.
 */
import { readFileSync } from "node:fs";
import { nestFactoryAbi } from "@qwaddle/nest/abi";
import { createPublicClient, http, type Address } from "viem";

const API = "https://sourcify.dev/server/v2";
const net = { testnet: { id: 1952, rpc: "https://testrpc.xlayer.tech/terigon" }, mainnet: { id: 196, rpc: "https://rpc.xlayer.tech" } }[process.argv[2] ?? ""];
if (!net) throw new Error("Say which network: testnet or mainnet");
const { id } = net;

const json = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const at = json(`../../app/public/deployments/${id}.json`) as Record<string, Address>;
// Every Nest and every collection is a small copy that points at one of these.
at.nest = await createPublicClient({ transport: http(net.rpc) }).readContract({ address: at.nests!, abi: nestFactoryAbi, functionName: "implementation" });
const CONTRACTS = {
  nests: "pq/NestFactory", nest: "pq/Nest", renderer: "art/PixelRenderer", layers: "art/Layers", gallery: "art/Gallery",
  remote: "art/Remote", implementation: "nft/Collection", qwaddle: "Qwaddle", market: "market/Market", heist: "Heist", twin: "Twin",
};

let failed = 0;
for (const [key, path] of Object.entries(CONTRACTS)) {
  const address = at[key];
  if (!address) continue;
  const match = await status(address) ?? (await submit(address, path)) ?? (await status(address));
  if (!match) failed++;
  console.log(`${match ? "ok    " : "FAILED"}  ${key.padEnd(15)} ${address}  ${match ?? ""}`);
}
console.log(`\nhttps://repo.sourcify.dev/${id}/<address>`);
process.exitCode = failed ? 1 : 0;

/** "exact_match" when even the metadata hash is the same, "match" when only the code is. */
async function status(address: Address): Promise<string | null> {
  const r = await fetch(`${API}/contract/${id}/${address}`);
  return r.ok ? ((await r.json()) as { match: string | null }).match : null;
}

async function submit(address: Address, path: string): Promise<null> {
  const name = path.split("/").pop()!;
  const { inputSourceName, buildInfoId } = json(`../artifacts/src/${path}.sol/${name}.json`);
  const { input, solcLongVersion } = json(`../artifacts/build-info/${buildInfoId}.json`);
  const r = await fetch(`${API}/verify/${id}/${address}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ stdJsonInput: input, compilerVersion: solcLongVersion, contractIdentifier: `${inputSourceName}:${name}` }),
  });
  const { verificationId, message } = (await r.json()) as { verificationId?: string; message?: string };
  if (!verificationId) {
    console.log(`        ${name}: ${message}`);
    return null;
  }
  for (let i = 0; i < 40; i++) {
    await new Promise((ok) => setTimeout(ok, 3_000));
    const job = (await (await fetch(`${API}/verify/${verificationId}`)).json()) as { isJobCompleted: boolean; error?: { message: string } };
    if (!job.isJobCompleted) continue;
    if (job.error) console.log(`        ${name}: ${job.error.message}`);
    break;
  }
  return null;
}
