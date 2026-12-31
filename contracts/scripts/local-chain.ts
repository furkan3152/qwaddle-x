/**
 * A local X Layer to develop against: npm run chain
 *
 * Hardhat has no post-quantum precompiles, so this puts a stand-in at their addresses and a
 * small RPC gateway in front. The gateway looks for Nest signatures in every request, checks
 * them for real with OKX's xlayer-pqc SDK, and registers only the valid ones.
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { executeDigest, mainInput, ML_DSA_PRECOMPILE, recoverDigest, recoveryInput, SLH_DSA_PRECOMPILE, verifyMainInput, verifyRecoveryInput } from "@qwaddle/nest";
import { heistAbi, nestAbi, nestFactoryAbi } from "@qwaddle/nest/abi";
import { concat, createTestClient, decodeFunctionData, http, keccak256, parseTransaction, publicActions, toHex, walletActions, type Address, type Hex } from "viem";
import { hardhat } from "viem/chains";

const NODE = "http://127.0.0.1:8547";
const node = spawn("npx", ["hardhat", "node", "--port", "8547"], { stdio: ["ignore", "ignore", "inherit"], cwd: new URL("..", import.meta.url) });
process.on("exit", () => node.kill());
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => process.exit());

const c = createTestClient({ chain: hardhat, mode: "hardhat", transport: http(NODE) }).extend(publicActions).extend(walletActions);
for (let i = 0; ; i++) {
  try { await c.getBlockNumber(); break; } catch (e) { if (i > 60) throw e; await new Promise((r) => setTimeout(r, 500)); }
}
const stand = JSON.parse(readFileSync(new URL("../artifacts/src/test/Stands.sol/PrecompileStand.json", import.meta.url), "utf8"));
for (const address of [ML_DSA_PRECOMPILE, SLH_DSA_PRECOMPILE]) await c.setCode({ address, bytecode: stand.deployedBytecode });
await c.setIntervalMining({ interval: 1 }); // one block a second, like X Layer
const [from] = await c.getAddresses();
const known = new Set<string>();
const register = async (to: Address, input: Hex) => {
  const h = keccak256(input);
  if (known.has(h)) return;
  known.add(h);
  await c.waitForTransactionReceipt({ hash: await c.sendTransaction({ account: from!, to, data: concat([toHex("Regs"), h]) }), pollingInterval: 100 });
};

async function look(to: Address | undefined, data: Hex | undefined): Promise<void> {
  if (!to || !data || data.length < 200) return;
  try {
    const { functionName, args } = decodeFunctionData({ abi: [...nestAbi, ...nestFactoryAbi, ...heistAbi], data });
    if (functionName === "execute" || functionName === "createAndExecute" || functionName === "attempt") {
      const nest = functionName === "execute" ? to
        : functionName === "attempt" ? await c.readContract({ address: to, abi: heistAbi, functionName: "nest" })
        : await c.readContract({ address: to, abi: nestFactoryAbi, functionName: "nestOf", args: [args[0], args[1]] });
      const [calls, deadline, pk, sig] = (functionName === "execute" ? args : functionName === "attempt" ? args.slice(1) : args.slice(2)) as unknown as [any, bigint, Hex, Hex];
      const nonce = (await c.getCode({ address: nest })) ? await c.readContract({ address: nest, abi: nestAbi, functionName: "nonce" }) : 0n;
      const input = mainInput(pk, sig, executeDigest(31337, nest, calls, nonce, deadline));
      if (verifyMainInput(input)) await register(ML_DSA_PRECOMPILE, input);
    } else if (functionName === "startRecovery") {
      const [key, n] = await Promise.all([c.readContract({ address: to, abi: nestAbi, functionName: "recoveryKey" }), c.readContract({ address: to, abi: nestAbi, functionName: "recoveryNonce" })]);
      const input = recoveryInput(key, recoverDigest(31337, to, args[0] as Hex, n), args[1] as Hex);
      if (verifyRecoveryInput(input)) await register(SLH_DSA_PRECOMPILE, input);
    }
  } catch { /* not one of ours, or malformed: the chain will say so */ }
}

createServer(async (req, res) => {
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-headers", "*");
  if (req.method !== "POST") return res.end();
  let body = "";
  for await (const chunk of req) body += chunk;
  const asked = [JSON.parse(body)].flat();
  for (const q of asked) {
    const p = q.params?.[0];
    if (q.method === "eth_call" || q.method === "eth_estimateGas" || q.method === "eth_sendTransaction") {
      // The verifier itself, asked directly by the site's check page.
      if (p?.to?.toLowerCase() === ML_DSA_PRECOMPILE.toLowerCase()) { try { if (verifyMainInput(p.data)) await register(ML_DSA_PRECOMPILE, p.data); } catch { /* invalid */ } }
      await look(p?.to, p?.data ?? p?.input);
    }
    if (q.method === "eth_sendRawTransaction") { const t = parseTransaction(p); await look(t.to as Address, t.data); }
  }
  const r = await fetch(NODE, { method: "POST", headers: { "content-type": "application/json" }, body });
  res.setHeader("content-type", "application/json");
  res.end(await r.text());
}).listen(8546, "127.0.0.1", () => console.log("Local X Layer at http://127.0.0.1:8546, chain 31337"));
