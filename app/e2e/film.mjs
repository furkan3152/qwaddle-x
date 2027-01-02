/**
 * Films the product for the demo video: the real site, on a real network, driven by this script.
 * Nothing is staged. Waiting for blocks is sped up, and the picture says so while it happens.
 *
 *   RPC=<rpc> WALLETS=<file> APP=<site> NET="X Layer testnet" node e2e/film.mjs <folder>
 *
 * WALLETS as in flow.mjs. KEEP=<file> keeps the recovery codes of the Nests it opens, for a network
 * where they are worth something. Needs ffmpeg. Writes film.mp4, and subtitles in English and Chinese.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createWalletClient, defineChain, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
const { chromium } = createRequire(import.meta.url)("playwright");

const { APP, RPC, NET = "X Layer testnet" } = process.env;
const OUT = process.argv[2];
const FAST = 10;
rmSync(OUT, { recursive: true, force: true });
mkdirSync(`${OUT}/frames`, { recursive: true });
const key = privateKeyToAccount(JSON.parse(readFileSync(process.env.WALLETS, "utf8"))[0]);
const rpc = async (method, params = []) => (await (await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json()).result;

// ---------------------------------------------------------------- camera

const proxy = process.env.HTTPS_PROXY && { server: process.env.HTTPS_PROXY, bypass: "127.0.0.1,localhost" };
const browser = await chromium.launch({ proxy, args: ["--force-device-scale-factor=1.5", "--window-size=1280,640"] });
const frames = []; // { file, at }
const marks = []; // { at, en, zh } or { at, fast }
let camera = null;
async function film(page) {
  if (camera) await camera.send("Page.stopScreencast");
  const cdp = await page.context().newCDPSession(page);
  camera = cdp;
  cdp.on("Page.screencastFrame", (f) => {
    if (camera === cdp) {
      const file = `frames/${String(frames.length).padStart(6, "0")}.jpg`;
      writeFileSync(`${OUT}/${file}`, Buffer.from(f.data, "base64"));
      frames.push({ file, at: Date.now() });
    }
    cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  });
  await page.bringToFront();
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: 1920, maxHeight: 960 });
}
const rest = (ms) => new Promise((ok) => setTimeout(ok, ms));
let until = 0;
/** Shows a sentence once the last one has been up long enough to read. */
async function say(en, zh) {
  await rest(Math.max(0, until - Date.now()));
  marks.push({ at: Date.now(), en, zh });
  until = Date.now() + 1300 + en.split(" ").length * 330;
}
/** Waits for the chain at high speed. */
async function fast(work) {
  await rest(Math.max(0, until - Date.now()));
  marks.push({ at: Date.now(), fast: true });
  const r = await work();
  marks.push({ at: Date.now(), fast: false });
  return r;
}

// -------------------------------------------------------------- visitors

const cursor = () => addEventListener("DOMContentLoaded", () => {
  const c = document.createElement("div");
  c.style.cssText = "position:fixed;z-index:2147483647;left:-40px;top:0;width:22px;height:22px;margin:-11px;border-radius:50%;background:#ffb84d88;border:2px solid #fff;pointer-events:none";
  document.documentElement.append(c);
  const hide = document.createElement("style"); // the recovery code of a real account
  hide.textContent = ".x-code{filter:blur(7px)}";
  document.documentElement.append(hide);
  addEventListener("mousemove", (e) => { c.style.left = `${e.clientX}px`; c.style.top = `${e.clientY}px`; }, true);
  addEventListener("mousedown", () => c.animate([{ transform: "scale(1)" }, { transform: "scale(.55)" }, { transform: "scale(1)" }], 260), true);
});
const wallet = `(() => {
  const provider = { request: ({ method, params }) => window.__wallet(method, params), on() {}, removeListener() {} };
  const say = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: { info: { rdns: "test.wallet", name: "Ordinary wallet", icon: "" }, provider } }));
  window.addEventListener("eip6963:requestProvider", say);
})()`;
async function asWallet(method, params = []) {
  if (/ccounts$/.test(method)) return [key.address];
  if (method !== "eth_sendTransaction") return rpc(method, params);
  const chain = defineChain({ id: Number(await rpc("eth_chainId")), name: NET, nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
  const { to, data, value, gas } = params[0];
  return createWalletClient({ account: key, chain, transport: http() }).sendTransaction({ to, data, value: BigInt(value ?? 0), gas: BigInt(gas) });
}
async function visitor(hasWallet) {
  const ctx = await browser.newContext({ viewport: null, ignoreHTTPSErrors: true });
  await ctx.addInitScript(cursor);
  if (hasWallet) {
    await ctx.exposeFunction("__wallet", asWallet);
    await ctx.addInitScript(wallet);
  }
  const page = await ctx.newPage();
  page.setDefaultTimeout(90_000);
  page.on("dialog", (d) => d.accept());
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true, hasUserVerification: true, hasPrf: true, isUserVerified: true, automaticPresenceSimulation: true } });
  const click = async (target) => {
    const l = (typeof target === "string" ? page.getByRole("button", { name: target }) : target).first();
    await l.waitFor();
    await l.evaluate((e) => { const r = e.getBoundingClientRect(); if (r.top < 90 || r.bottom > innerHeight - 60) scrollBy({ top: r.top - innerHeight / 2, behavior: "smooth" }); });
    await rest(700);
    const b = await l.boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 28 });
    await rest(250);
    await l.click({ delay: 80 }); // checks that the button is still there and really receives it
  };
  const look = async (selector) => {
    await page.locator(selector).first().evaluate((e) => e.scrollIntoView({ block: "center", behavior: "smooth" }));
    await rest(900);
  };
  const type = async (name, text) => { const l = page.getByRole("textbox", { name, exact: true }); await l.click(); await l.pressSequentially(text, { delay: 45 }); };
  return { page, click, look, type, open: (hash) => page.goto(`${APP}/#${hash}`), toast: (text) => page.locator(".toast.is-ok", { hasText: text }).first().waitFor() };
}
async function newNest(v) {
  await v.click("Make my Nest");
  await v.page.locator(".x-code span").first().waitFor();
  const code = (await v.page.locator(".x-code span").allInnerTexts()).join("-");
  if (process.env.KEEP) appendFileSync(process.env.KEEP, `${code}\n`, { mode: 0o600 });
  await rest(1800);
  await v.click(v.page.getByText("I saved both somewhere safe"));
  await v.click("Continue");
}
/** A plain full-screen card. */
const stage = await visitor(false);
const font = readFileSync(new URL("../../node_modules/@fontsource/pixelify-sans/files/pixelify-sans-latin-700-normal.woff2", import.meta.url), "base64");
const card = (html) => stage.page.setContent(`<style>@font-face{font-family:"Pixelify Sans";font-weight:700;src:url(data:font/woff2;base64,${font})}
  body{margin:0;height:100vh;background:#060919 url(${APP}/hero.png) right bottom/1500px no-repeat;image-rendering:pixelated;color:#fff;font:22px/1.5 Inter,system-ui,sans-serif;overflow:hidden}
  main{padding:56px 72px} h1{font:700 60px/1.08 "Pixelify Sans",monospace;margin:0 0 18px} p{margin:0 0 10px;color:#c5dcff;font-size:25px}
  .term{background:#05070f;height:100vh;box-sizing:border-box;font:19px/1.65 "DejaVu Sans Mono",monospace;color:#c9d4ee;padding:34px 48px;white-space:pre-wrap} .g{color:#4be3a7} .d{color:#7f8db3}
</style>${html}`);

// ---------------------------------------------------------------- the film

await card(`<main><h1>NFTs that a stolen<br>wallet key can't move</h1><p>Qwaddle, a launchpad and marketplace on X Layer</p></main>`);
await rest(600);
await film(stage.page);
await say("If someone gets your wallet's key, they take every NFT in it.", "只要拿到你的钱包私钥，就能拿走里面所有的 NFT。");
const ann = await visitor(false);
await ann.open("/heist");
await ann.page.locator(".x-method").first().waitFor();
await ann.page.locator(".x-twin img").nth(1).waitFor();
await rest(1500);
await film(ann.page);
await say("This private key is public. One penguin sits in its ordinary wallet, the twin in a Nest on Qwaddle.", "这把私钥是公开的。一只企鹅在它的普通钱包里，另一只在 Qwaddle 的 Nest 账户里。");
await rest(1500);
await say("Use the key on both.", "用它同时去偷这两只。");
await ann.click("Use the key on both");
await fast(() => ann.page.locator(".x-answer.refused").waitFor());
await say(`The wallet's penguin is gone. The Nest refused. Both are real transactions on ${NET}.`, "钱包里的企鹅被偷走了，Nest 拒绝了。两笔都是真实的链上交易。");
await rest(1800);
await say("The Nest obeys only ML-DSA-65, a post-quantum signature that X Layer itself checks.", "Nest 只听从 ML-DSA-65，一种由 X Layer 自己验证的抗量子签名。");
await rest(1500);

await ann.open("/");
await ann.page.getByRole("button", { name: "Mint for free" }).waitFor();
await say("Genesis is open: 1,111 free penguins. It takes a fingerprint. No wallet, no seed phrase, no OKB.", "创世系列已开放：1,111 只免费企鹅。只需一次指纹，无需钱包、助记词或 OKB。");
await ann.click("Mint for free");
await rest(1200);
await newNest(ann);
await say("The device makes an ML-DSA-65 key. X Layer's own precompile checks its signature, and only then the NFT exists.", "设备生成 ML-DSA-65 密钥，由 X Layer 原生预编译合约验证签名后，NFT 才会铸造。");
await fast(async () => { await ann.page.getByText(/^#\d+ is yours$/).waitFor(); await ann.page.locator(".x-drawn img").waitFor(); });
await ann.look(".x-won");
await rest(1200);
await say("Keep it in the Nest for a day, and a free chick hatches for you.", "在 Nest 里保留一天，就会免费孵出一只小企鹅。");
await rest(800);
await ann.click("See my NFT");
await ann.page.locator(".x-birth").waitFor();
await ann.look(".x-birth");
await say("Every NFT keeps its birth signature. Ask X Layer to check it again: accepted.", "每个 NFT 都保留它的诞生签名。让 X Layer 再验证一次：通过。");
await ann.click("Ask X Layer");
await ann.page.locator(".x-birth .x-stamp", { hasText: "Accepted" }).waitFor();
await rest(1500);
await say("Change one bit, and X Layer refuses it.", "改动一个比特，X Layer 就会拒绝。");
await ann.click(ann.page.locator(".x-sig button").nth(40));
await ann.page.locator(".x-birth .x-stamp", { hasText: "Refused" }).waitFor();
await rest(2000);

await say("Selling needs the same key. The NFT stays in the seller's account until it is sold.", "出售同样需要这把密钥。售出之前，NFT 一直留在卖家账户里。");
await ann.click("Sell it");
await ann.type("Price in OKB", "0.005");
await ann.click("List it");
await fast(() => ann.page.getByText("Take it off the market").waitFor());
const item = ann.page.url().split("#")[1];
await rest(800);
const bob = await visitor(true);
await bob.open(item);
await bob.page.getByRole("button", { name: "Buy into a new Nest" }).waitFor();
await rest(1200);
await film(bob.page);
await say("A buyer can pay from any ordinary wallet. The NFT goes straight into their own protected account.", "买家可以用任何普通钱包付款，NFT 会直接进入买家自己的受保护账户。");
await bob.click("Buy into a new Nest");
await rest(900);
await newNest(bob);
await fast(async () => { await bob.toast("Buy "); await bob.page.getByText("Sell it").waitFor(); });
await bob.look(".x-history");
await say("Its history is Unbroken: no ordinary key could ever move it. Once lost, that mark never comes back.", "它的历史是 Unbroken：从未有普通私钥能移动它。这个标记一旦失去，就无法恢复。");
await rest(1800);

const art = await bob.page.evaluate(async () => Promise.all(Array.from({ length: 6 }, async (_, n) => {
  // A 32 by 32 polar landscape, drawn large: a banded sky, a sun or moon, two ridges, ice and its light.
  const c = document.createElement("canvas"); c.width = c.height = 960; const g = c.getContext("2d");
  const dot = (x, y, w, h, fill) => { g.fillStyle = fill; g.fillRect(x * 30, y * 30, w * 30, h * 30); };
  const [hue, light] = [[18, 58], [205, 66], [150, 40], [182, 46], [262, 34], [318, 50]][n];
  for (let y = 0; y < 20; y++) dot(0, y, 32, 1, `hsl(${hue + Math.floor(y / 3) * 7} 62% ${light - 16 + Math.floor(y / 3) * 5}%)`);
  for (let i = 0; i < 14; i++) dot((i * 11 + n * 5) % 32, (i * 7 + n * 3) % 11, 1, 1, "#ffffffaa");
  const [sx, sy] = [5 + n * 4, 4 + (n % 3) * 2];
  dot(sx, sy - 1, 3, 5, "#fff6d8"); dot(sx - 1, sy, 5, 3, "#fff6d8");
  const ridge = (base, tall, step, fill, snow) => { for (let x = 0; x < 32; x++) { const h = Math.abs(((x + n * 5) % step) - step / 2) * tall; const top = Math.round(base - tall * step / 2 + h); dot(x, top, 1, 32 - top, fill); if (h < tall * 2) dot(x, top, 1, 1, snow); } };
  ridge(20, 0.8, 14, `hsl(${hue + 20} 38% 34%)`, "#dcecff"); ridge(22, 0.6, 10, `hsl(${hue + 30} 42% 22%)`, "#a9c8ee");
  dot(0, 23, 32, 9, `hsl(${hue + 10} 45% 72%)`); dot(0, 23, 32, 1, "#f4faff");
  for (let i = 0; i < 9; i++) dot((i * 13 + n * 7) % 28, 25 + (i % 6), 2 + (i % 3), 1, `hsl(${hue} 50% 84%)`);
  return c.toDataURL("image/png").split(",")[1];
})));
await bob.open("/create");
await say("Any community can launch. Drop in finished images and a file with names and traits.", "任何社区都能发行。拖入成品图片和一份名称与属性表即可。");
await bob.click(bob.page.getByText("I have finished images"));
const chooser = bob.page.waitForEvent("filechooser");
await bob.click("Choose files");
await (await chooser).setFiles([
  ...art.map((b, i) => ({ name: `${i + 1}.png`, mimeType: "image/png", buffer: Buffer.from(b, "base64") })),
  { name: "names.csv", mimeType: "text/csv", buffer: Buffer.from("file,name,Sky\n1.png,Dawn,Red\n2.png,Noon,Yellow\n3.png,Aurora,Green\n4.png,Lagoon,Teal\n5.png,Dusk,Blue\n6.png,Orchid,Pink") },
]);
await bob.page.getByText("6 images named").waitFor();
await bob.look(".x-pieces");
await rest(1200);
await bob.type("Name", "Polar Skies");
await say("Paste your token's holders, and they go first. Qwaddle earns 2.5% of paid mints and 1% of sales.", "粘贴你的代币持有者名单，让他们优先铸造。Qwaddle 收取付费铸造的 2.5% 和交易的 1%。");
await bob.click(bob.page.getByText("People on my list"));
await bob.page.getByRole("textbox", { name: "Their addresses" }).fill(`address,amount\n${key.address},12\n0x97cfa1f04861fec1d3093caae908261fbe4e61ae,4`);
await bob.look("textarea[placeholder], .x-form:last-of-type textarea");
await rest(1500);
const topUp = bob.page.getByRole("button", { name: "Send it from my wallet" });
await topUp.waitFor({ timeout: 8000 }).catch(() => {});
if (await topUp.count()) {
  await bob.click(topUp);
  await fast(() => bob.toast("Top up my Nest"));
}
await say("The images are stored whole on X Layer, and sealed. Nobody can change them later, not even us.", "图片完整存储在 X Layer 上并封存。之后没有人能更改，包括我们。");
await bob.click("Launch on X Layer");
await rest(2200);
await bob.click("Launch now");
await fast(async () => { await bob.page.waitForURL(/#\/c\/0x/); await bob.page.getByRole("button", { name: "Mint for free" }).waitFor(); await rest(2500); });
await rest(3000);

const proof = execFileSync("npm", ["run", "-s", "proof", "-w", "contracts"], { cwd: new URL("../..", import.meta.url), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().split("\n");
await card(`<div class="term"><span class="d">$</span> npm run proof\n</div>`);
await film(stage.page);
await say("Don't trust the video. One command checks our account code against X Layer mainnet: no wallet, no OKB.", "不必相信视频。一条命令即可在 X Layer 主网上验证我们的账户代码：无需钱包，无需 OKB。");
for (const line of proof) {
  await stage.page.evaluate((l) => {
    const t = document.querySelector(".term");
    const s = document.createElement("span");
    s.textContent = `${l}\n`;
    if (/^ok/.test(l)) s.className = "g";
    t.append(s);
  }, line);
  await rest(420);
}
await rest(3500);
await card(`<main><h1>Qwaddle</h1><p>Built on X Layer's native ML-DSA-65 and SLH-DSA checks</p><p>github.com/furkan3152/qwaddle-x</p><p style="font-size:19px;color:#8fa6d6">Filmed on ${NET}, with a script at the mouse. Only the waiting is sped up.</p></main>`);
await say("Qwaddle. NFTs that a stolen wallet key can't move.", "Qwaddle：钱包私钥被盗，NFT 也转不走。");
await rest(5000);
const end = Date.now();
await camera.send("Page.stopScreencast");

// ------------------------------------------------------------------ cut

// Real time to film time: the marked waits run FAST times as fast.
const begin = marks.find((m) => m.en).at;
const speed = [{ at: begin, k: 1 }, ...marks.filter((m) => "fast" in m).map((m) => ({ at: m.at, k: m.fast ? FAST : 1 }))];
const time = (t) => speed.reduce((s, p, i) => s + Math.max(0, Math.min(t, speed[i + 1]?.at ?? Infinity) - p.at) / p.k, 0) / 1000;
const list = (items) => `ffconcat version 1.0\n${items.map((x, i) => `file ${x.file}\nduration ${Math.max(0.001, time(items[i + 1]?.at ?? end) - time(x.at)).toFixed(4)}`).join("\n")}\nfile ${items.at(-1).file}\n`;
const first = frames.findLastIndex((f) => f.at <= begin);
const used = frames.slice(Math.max(0, first)).map((f, i) => (i ? f : { ...f, at: begin }));
writeFileSync(`${OUT}/frames.txt`, list(used));

const strip = await browser.newPage();
await strip.setViewportSize({ width: 1280, height: 80 });
const strips = [];
let now = { en: "" };
let quick = false;
for (const m of marks.filter((x) => x.at >= begin)) {
  if ("fast" in m) quick = m.fast;
  else now = m;
  await strip.setContent(`<body style="margin:0;height:80px;background:#05070f;display:flex;align-items:center;justify-content:center;font:600 23px/1.3 Inter,'DejaVu Sans',sans-serif;color:#fff;text-align:center"><div style="max-width:1080px;text-wrap:balance">${now.en}</div>${quick ? `<div style="position:absolute;right:14px;color:#ffb84d;font-size:15px">waiting<br>×${FAST}</div>` : ""}`);
  const file = `strip-${String(strips.length).padStart(3, "0")}.png`;
  await strip.screenshot({ path: `${OUT}/${file}` });
  strips.push({ file, at: m.at });
}
writeFileSync(`${OUT}/strips.txt`, list(strips));
const stamp = (s) => `${new Date(s * 1000).toISOString().slice(11, 23).replace(".", ",")}`;
const spoken = marks.filter((m) => m.en);
for (const lang of ["en", "zh"]) writeFileSync(`${OUT}/film.${lang}.srt`, spoken.map((m, i) => `${i + 1}\n${stamp(time(m.at))} --> ${stamp(time(spoken[i + 1]?.at ?? end) - 0.05)}\n${m[lang]}\n`).join("\n"));
await browser.close();
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-i", "frames.txt", "-f", "concat", "-i", "strips.txt", "-filter_complex",
  "[0:v]fps=30,scale=1920:960,setsar=1[a];[1:v]fps=30,scale=1920:120,setsar=1[b];[a][b]vstack=shortest=1,format=yuv420p", "-c:v", "libx264", "-crf", "20", "-preset", "medium", "-movflags", "+faststart", "film.mp4"], { cwd: OUT, stdio: "inherit" });
console.log(`film.mp4, ${Math.round(time(end))} seconds`);
