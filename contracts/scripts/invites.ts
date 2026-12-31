/**
 * Makes invite codes for a collection's list.
 *
 *   npm run invites -- 300 https://site [more-addresses.json]
 *
 * Each code is the private key of a fresh address that owns nothing and can do one thing: say
 * which Nest may use its place. Writes two files to QWADDLE_INVITES (default ~/.config/qwaddle):
 *   list.json     the addresses, for GENESIS_LIST; safe to publish
 *   invites.txt   one link per line, to hand out; keep it private until then
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { getAddress, type Address } from "viem";

const [count, site, extra] = process.argv.slice(2);
if (!(Number(count) > 0) || !site) throw new Error("npm run invites -- <how many> <site> [addresses.json]");
const dir = process.env.QWADDLE_INVITES ?? join(homedir(), ".config", "qwaddle");
if (existsSync(join(dir, "invites.txt"))) throw new Error(`${dir}/invites.txt exists already; move it away first`);

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const code = (key: string) => {
  let n = BigInt(key), s = "";
  while (n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  return `Q${s}`;
};
const keys = Array.from({ length: Number(count) }, () => generatePrivateKey());
const more = extra ? (JSON.parse(readFileSync(extra, "utf8")) as string[]).map((a) => getAddress(a)) : [];
const list: Address[] = [...new Set([...more, ...keys.map((k) => privateKeyToAccount(k).address)])];
mkdirSync(dir, { recursive: true, mode: 0o700 });
writeFileSync(join(dir, "list.json"), JSON.stringify(list));
writeFileSync(join(dir, "invites.txt"), keys.map((k) => `${site.replace(/\/$/, "")}/#/?invite=${code(k)}`).join("\n") + "\n", { mode: 0o600 });
console.log(`${keys.length} invites and ${more.length} addresses written to ${dir}`);
