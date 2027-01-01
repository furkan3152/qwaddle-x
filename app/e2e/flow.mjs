/**
 * Walks the whole product in a real browser against a local chain.
 * Needs: npm run chain, a local deployment, the gas server on 8787 and the app on 5199.
 *   node e2e/flow.mjs [folder for screenshots]
 *
 * On X Layer testnet instead: RPC=https://testrpc.xlayer.tech/terigon and WALLETS=<file>, a JSON
 * array of two private keys with a little test OKB. Those keys play the visitors' ordinary wallets.
 */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createWalletClient, defineChain, http } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
const { chromium } = createRequire(import.meta.url)("playwright");

const APP = process.env.APP ?? "http://localhost:5199" /* passkeys need a name, not an IP */;
const RPC = process.env.RPC ?? "http://127.0.0.1:8546";
const LOCAL = RPC.includes("127.0.0.1");
const PRICE = LOCAL ? "0.5" : "0.005";
const PATIENCE = LOCAL ? 30_000 : 60_000;
const OUT = process.argv[2];
if (OUT) mkdirSync(OUT, { recursive: true });
const rpc = async (method, params = []) => {
  const r = await (await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json();
  if (r.error) throw new Error(r.error.message);
  return r.result;
};
/** Locally the node signs for its own accounts; on testnet the keys come from a file. */
const keys = LOCAL ? [] : JSON.parse(readFileSync(process.env.WALLETS, "utf8")).map((k) => privateKeyToAccount(k));
const stranger = () => privateKeyToAccount(generatePrivateKey()).address;
const [payer, helper, other, target] = LOCAL ? (await rpc("eth_accounts")).slice(6, 10) : [keys[0].address, keys[1].address, stranger(), stranger()];

async function asWallet(account, method, params = []) {
  if (method === "eth_requestAccounts" || method === "eth_accounts") return [account];
  if (!LOCAL) {
    const key = keys.find((k) => k.address === account);
    if (method === "personal_sign") return key.signMessage({ message: { raw: params[0] } });
    if (method === "eth_sendTransaction") {
      const id = Number(await rpc("eth_chainId"));
      const chain = defineChain({ id, name: "X Layer", nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
      const { to, data, value, gas } = params[0];
      return createWalletClient({ account: key, chain, transport: http() }).sendTransaction({ to, data, value: BigInt(value ?? 0), gas: BigInt(gas) });
    }
  }
  if (method === "personal_sign") return rpc("eth_sign", [params[1], params[0]]);
  return rpc(method, params);
}
const wallet = `(() => {
  const provider = { request: ({ method, params }) => window.__wallet(method, params), on() {}, removeListener() {} };
  const say = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: { info: { rdns: "test.wallet", name: "Test wallet", icon: "" }, provider } }));
  window.addEventListener("eip6963:requestProvider", say);
})()`;

const browser = await chromium.launch(LOCAL ? { args: ["--no-proxy-server"] } : process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: "127.0.0.1,localhost" } } : {});
const errors = [];
const pages = [];
process.on("uncaughtException", async (e) => {
  console.error(e.message.split("\n")[0], e.stack?.match(/flow\.mjs:\d+/)?.[0], [...new Set(errors)]);
  if (OUT) for (const [i, p] of pages.entries()) await p.screenshot({ path: `${OUT}/failed-${i}.png`, fullPage: true }).catch(() => {});
  process.exit(1);
});
let shots = 0;
async function visitor({ account, passkey, phone } = {}) {
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1360, height: 900 }, acceptDownloads: true, ignoreHTTPSErrors: !LOCAL });
  if (account) {
    await ctx.exposeFunction("__wallet", (method, params) => asWallet(account, method, params));
    await ctx.addInitScript(wallet);
  }
  const page = await ctx.newPage();
  pages.push(page);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/400 \(Bad Request\)/.test(m.text()) && errors.push(m.text()));
  page.on("dialog", (d) => d.accept());
  if (passkey) {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true, hasUserVerification: true, hasPrf: true, isUserVerified: true, automaticPresenceSimulation: true } });
  }
  const at = (hash) => page.goto(`${APP}/#${hash}`);
  const shot = async (name) => OUT && page.screenshot({ path: `${OUT}/${String(++shots).padStart(2, "0")}-${name}.png` });
  const ok = (text) => page.locator(".toast.is-ok", { hasText: text }).first().waitFor({ timeout: PATIENCE });
  const press = (name, scope = page) => scope.getByRole("button", { name, exact: false }).first().click({ timeout: PATIENCE });
  return { page, at, shot, ok, press };
}
const step = (s) => console.log("✓", s);

async function openNest(v, password) {
  if (password) {
    if (await v.page.getByRole("button", { name: "Use a password instead" }).count()) await v.press("Use a password instead");
    else await v.press("Make my Nest");
    await v.page.getByRole("textbox", { name: "Password" }).fill(password);
    await v.press("Create the key");
  } else await v.press("Make my Nest");
  await v.page.locator(".x-code span").first().waitFor({ timeout: PATIENCE });
  const code = (await v.page.locator(".x-code span").allInnerTexts()).join("-");
  await v.shot("recovery-code");
  await v.page.getByText("I saved both somewhere safe").click();
  await v.press("Continue");
  await v.page.getByRole("dialog").waitFor({ state: "hidden", timeout: PATIENCE });
  return code;
}

// A visitor with nothing: no wallet, no OKB.
const ann = await visitor();
await ann.at("/");
await ann.press("Mint for free");
await ann.shot("open");
const annCode = await openNest(ann, "correct horse battery");
await ann.page.getByText(/^#\d+ is yours$/).waitFor({ timeout: PATIENCE });
await ann.page.locator(".x-drawn img").waitFor({ timeout: PATIENCE });
await ann.shot("minted");
const annId = Number((await ann.page.getByText(/^#\d+ is yours$/).innerText()).match(/\d+/)[0]);
step(`minted #${annId} in one flow: new Nest, no wallet, no OKB; art revealed`);
await ann.press("See my NFT");
await ann.press("Ask X Layer");
await ann.page.locator(".x-birth .x-stamp", { hasText: "Accepted" }).waitFor({ timeout: PATIENCE });
await ann.page.locator(".x-sig button").nth(40).click();
await ann.page.locator(".x-birth .x-stamp", { hasText: "Refused" }).waitFor({ timeout: PATIENCE });
await ann.shot("birth-signature");
step("replayed its birth signature: accepted, and refused with one bit changed");
await ann.press("Sell it");
await ann.page.getByRole("textbox", { name: "Price in OKB" }).fill(PRICE);
await ann.shot("sell");
await ann.press("List it");
await ann.ok("List ");
await ann.page.getByText("Take it off the market").waitFor();
const itemUrl = ann.page.url().split("#")[1];
const genesis = itemUrl.split("/")[2];
step("listed it, gas paid by the server");

// A buyer with a wallet and a passkey.
const bob = await visitor({ account: payer, passkey: true });
await bob.at(itemUrl);
await bob.press("Buy into a new Nest");
await openNest(bob);
await bob.ok("Buy ");
await bob.page.getByText("Sell it").waitFor();
await bob.shot("bought");
step("bought in one flow: new Nest with a passkey, paid from an ordinary wallet");
await ann.at("/nest");
await ann.page.waitForFunction((x) => document.querySelector(".x-nest-stats")?.textContent?.includes(x), String(Number((Number(PRICE) * 0.94).toFixed(6))), { timeout: PATIENCE });
await ann.shot("nest");
step("the seller's Nest received the money");

// Money out, then locked and unlocked.
const before = BigInt(await rpc("eth_getBalance", [target, "latest"]));
await ann.press("Take OKB out");
await ann.page.getByRole("textbox", { name: "To" }).fill(target);
await ann.page.getByRole("textbox", { name: "Amount in OKB" }).fill(String(Number(PRICE) / 5));
await ann.page.getByRole("dialog").getByRole("button", { name: "Send", exact: true }).click();
await ann.ok("Take OKB out");
assert.equal(BigInt(await rpc("eth_getBalance", [target, "latest"])) - before, BigInt(Math.round(Number(PRICE) / 5 * 1e6)) * 10n ** 12n);
step("the Nest sent OKB and paid its own gas, still without a wallet");

// Sending to an ordinary wallet leaves a permanent mark.
await bob.press("Send it");
await bob.page.getByRole("textbox", { name: "To" }).fill(other);
await bob.page.getByText("will be marked Broken forever").waitFor();
await bob.shot("send-warning");
await bob.press("Send and break its history");
await bob.ok("Send ");
await bob.page.locator(".x-history .x-mark.broken").waitFor({ timeout: PATIENCE });
await bob.shot("broken");
step("sent it to an ordinary wallet: marked Broken");

// The heist.
await ann.at("/heist");
for (const [i, name] of ["Use the leaked wallet key", "Bring my own quantum key", "Reuse a real signature"].entries()) {
  await ann.page.locator(".x-method").nth(i).click();
  await ann.page.locator(".x-answer.refused").waitFor({ timeout: PATIENCE });
  if (!i) await ann.page.locator(".x-answer.took").waitFor({ timeout: PATIENCE });
  await ann.page.locator(".x-answer.refused").getByText(LOCAL ? "Share" : "Your attempt is on the record").waitFor();
  await ann.page.waitForTimeout(1500);
  assert.ok(await ann.page.locator(".x-answer.refused").evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), "the verdict is on screen");
  if (!i) await ann.shot("heist");
  step(`heist refused: ${name}`);
}

// The check page.
await ann.at("/check");
await ann.press("Run the check");
await ann.page.locator(".x-lines li").nth(2).waitFor({ timeout: PATIENCE });
assert.deepEqual(await ann.page.locator(".x-lines .x-stamp").allInnerTexts(), ["Accepted", "Refused", "Refused"]);
await ann.page.getByRole("textbox", { name: "Address" }).fill(payer);
await ann.press("Check", ann.page.locator("form"));
await ann.page.getByText("Yes, one day").waitFor();
await ann.page.locator(".x-shown code").waitFor({ timeout: PATIENCE });
await ann.shot("check");
step("precompile answers: accepted, refused, refused; the wallet check found the public key a wallet once showed");

// A community launches its own collection from finished pictures, with a CSV and a holder list.
const art = await ann.page.evaluate(async () => Promise.all(Array.from({ length: 6 }, async (_, n) => {
  const c = document.createElement("canvas"); c.width = c.height = 900; const g = c.getContext("2d");
  const sky = g.createLinearGradient(0, 0, 900, 900); sky.addColorStop(0, `hsl(${n * 60} 70% 60%)`); sky.addColorStop(1, `hsl(${n * 60 + 80} 70% 25%)`);
  g.fillStyle = sky; g.fillRect(0, 0, 900, 900);
  for (let i = 0; i < 40; i++) { g.fillStyle = `hsla(${i * 9 + n * 60} 80% 70% / .4)`; g.beginPath(); g.arc((i * 211) % 900, (i * 137 + n * 90) % 900, 20 + (i % 7) * 14, 0, 7); g.fill(); }
  const b = await new Promise((r) => c.toBlob(r, "image/png"));
  return new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result.split(",")[1]); f.readAsDataURL(b); });
})));
await bob.at("/create");
await bob.press("I have finished images");
const chooser = bob.page.waitForEvent("filechooser");
await bob.press("Choose files");
await (await chooser).setFiles([
  ...art.map((b, i) => ({ name: `${i + 1}.png`, mimeType: "image/png", buffer: Buffer.from(b, "base64") })),
  { name: "bad.png", mimeType: "image/png", buffer: Buffer.from("not a picture") },
  { name: "names.csv", mimeType: "text/csv", buffer: Buffer.from('file,name,Sky\n1.png,Dawn,Red\n2.png,"Noon, bright",Yellow\n3.png,Pond,Green\n4.png,Lagoon,Teal\n5.png,Dusk,Blue\n6.png,Orchid,Pink\n9.png,Ghost,None') },
]);
await bob.page.getByText("6 images named").waitFor({ timeout: PATIENCE });
await bob.page.getByText("No image for 9").waitFor();
await bob.press("Launch on X Layer");
await bob.page.getByText("Give it a name").first().waitFor();
await bob.page.getByRole("textbox", { name: "Name", exact: true }).fill("Bubble Skies");
await bob.page.getByRole("textbox", { name: "Description" }).fill("Six skies full of bubbles.");
await bob.page.getByText("People on my list").click();
await bob.page.getByRole("textbox", { name: "Their addresses" }).fill(`address,amount\n${helper},12\n${helper},12\n${other},4`);
await bob.page.getByText("2 addresses, one place each. 1 repeated").waitFor();
await bob.page.waitForTimeout(1200);
await bob.page.reload(); // the draft survives
await bob.page.getByText("Bubble Skies").first().waitFor();
await bob.shot("create");
const nestOfBob = JSON.parse(await bob.page.evaluate(() => Object.entries(localStorage).find(([, v]) => v.includes('"nest"'))[1])).nest;
await bob.press("Send it from my wallet");
await bob.ok("Top up my Nest");
await bob.press("Launch on X Layer");
await bob.press("Launch now");
await bob.page.waitForURL(/#\/c\/0x/, { timeout: 3 * PATIENCE });
await bob.press("Mint for free");
await bob.page.getByText(/^#1 is yours$/).waitFor({ timeout: PATIENCE });
await bob.page.locator(".x-drawn img").waitFor({ timeout: PATIENCE });
await bob.page.waitForTimeout(800);
await bob.shot("launched");
assert.ok(BigInt(await rpc("eth_getBalance", [nestOfBob, "latest"])) > 0n);
step("launched six pictures, whole on chain, paid by the Nest, and minted one");
await bob.page.getByText("Manage your collection").click();
await bob.page.locator(".x-manage").getByRole("textbox", { name: "Price", exact: true }).fill("0.002");
await bob.press("Save", bob.page.locator(".x-manage"));
await bob.ok("Change how it sells");
await bob.page.locator(".x-col-mint").getByText("0.002").first().waitFor({ timeout: PATIENCE });
await bob.shot("manage");
step("changed the price afterwards");

// The other way: pixel layers, started from the example.
await bob.at("/create");
await bob.press("Mix pixel layers");
await bob.press("Show me an example");
await bob.page.getByRole("textbox", { name: "Name", exact: true }).fill("Small Fish");
await bob.page.getByText("Everyone can mint").click(); // only the holders of another collection
await bob.page.getByText("People on my list").click();
await bob.page.getByLabel("Add the holders of a Qwaddle collection").selectOption({ label: "Bubble Skies" });
await bob.page.getByText("1 address, one place each").waitFor({ timeout: PATIENCE });
await bob.press("Launch on X Layer");
await bob.press("Launch now");
await bob.page.waitForURL(/#\/c\/0x/, { timeout: 3 * PATIENCE });
await bob.at("/nest");
await bob.page.locator("section[aria-labelledby=places] .x-place", { hasText: "Small Fish" }).click({ timeout: PATIENCE });
await bob.page.getByText("You are on this collection's list").waitFor({ timeout: PATIENCE });
await bob.shot("own-place");
await bob.press("Mint for free");
await bob.page.getByText(/^#1 is yours$/).waitFor({ timeout: PATIENCE });
step("launched pixel layers for another collection's holders; one of them found the place and used it");

// Losing the key: a new device, the recovery code, two days.
const nest = JSON.parse(await ann.page.evaluate(() => Object.entries(localStorage).find(([, v]) => v.includes('"nest"'))[1])).nest;
const again = await visitor({ account: helper });
await again.at("/nest");
await again.page.getByText("I lost my key and have a recovery code").click();
await again.page.getByRole("textbox", { name: "Address of the Nest" }).fill(nest);
await again.page.getByRole("textbox", { name: "Recovery code" }).fill(annCode);
const pw = again.page.getByRole("textbox", { name: "Password for the new key" });
await pw.waitFor({ timeout: 2 * PATIENCE });
await pw.fill("a new password here");
await again.press("Start: a new key now");
await again.ok("Start the recovery");
await again.page.getByText("Waiting until").waitFor({ timeout: PATIENCE });
await again.shot("recovery");
await ann.at("/nest");
await ann.page.reload();
await ann.page.getByText("Someone is replacing").waitFor({ timeout: PATIENCE });
await ann.shot("recovery-alarm");
step("recovery started; the old device shows the alarm and can stop it");
if (LOCAL && process.env.TIME_TRAVEL !== "0") {
  await rpc("evm_increaseTime", [2 * 86400 + 60]);
  await rpc("evm_mine");
  await again.page.clock.install({ time: Number((await rpc("eth_getBlockByNumber", ["latest", false])).timestamp) * 1000 + 120_000 });
  await again.page.reload();
  await again.page.getByText("I lost my key and have a recovery code").click();
  await again.page.getByRole("textbox", { name: "Address of the Nest" }).fill(nest);
  await again.press("Finish the recovery");
  await again.page.getByRole("heading", { name: "My Nest" }).waitFor({ timeout: PATIENCE });
  step("recovered the Nest with a new key after two days");
}

await ann.at("/stats");
await ann.page.getByText("Nests that signed").waitFor({ timeout: PATIENCE });
await ann.page.locator(".x-day").first().waitFor({ timeout: PATIENCE });
await ann.shot("stats");
await ann.at("/");
await ann.page.locator(".act-table tbody tr").first().waitFor({ timeout: PATIENCE });
await ann.page.evaluate(() => scrollTo(0, document.body.scrollHeight));
await ann.shot("home-after");
await browser.close();
assert.deepEqual([...new Set(errors)], [], "the browser console stayed clean");
console.log("All good");
