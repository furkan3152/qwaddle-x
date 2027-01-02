/**
 * The minter card: a trading card for somebody about to hatch a penguin. Everything on it follows
 * from their X name, so the same name always gets the same egg, sky and numbers.
 */
import { cardCode, cardSeed } from "@qwaddle/nest/card";
import pixelify from "../../../node_modules/@fontsource/pixelify-sans/files/pixelify-sans-latin-700-normal.woff2?url";

export { cardCode };
const W = 1600;
const H = 900;
const U = 5; // screen pixels to a unit of the picture

const load = (src: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
/** The site leaves this font's digits out; the card wants them. */
let face: Promise<unknown> | undefined;
const font = () => (face ??= new FontFace("Card", `url(${pixelify})`, { weight: "700" }).load().then((f) => document.fonts.add(f)));
/** Numbers from 0 to 1, always the same ones for a name. */
function dice(handle: string) {
  const s = cardSeed(handle);
  let at = 0;
  return () => { at = (at + 5) % 58; return parseInt(s.slice(2 + at, 8 + at), 16) / 0xffffff; };
}
const SKIES = [
  ["#0b1038", "#1b2468", "#3a3a94", "#6b4fae", "#a866b4"], ["#04222e", "#07414a", "#0c6a66", "#1c9a7c", "#5fd29a"],
  ["#2a0c3a", "#5b1a5a", "#9b2f6b", "#dc5a66", "#ffa06a"], ["#07153a", "#0e2f6e", "#1c5aa6", "#3f92d6", "#93d2f2"],
  ["#1d0b3d", "#38177a", "#5c2bb8", "#8b4ff0", "#c79bff"], ["#2b1206", "#6a2a10", "#b8541c", "#f2933a", "#ffd37a"],
];
const SHELLS = [["#ffffff", "#6cb4ec", "#a9c8ee"], ["#fff3d6", "#ffb02e", "#e6c48a"], ["#eafff6", "#2bdc98", "#a5dcc4"], ["#ffeaf3", "#ff6fa5", "#e6b0c6"], ["#f1eaff", "#9b6cff", "#c3b3ea"], ["#2a3158", "#2bffb0", "#181d3c"]];
const KINDS = ["Early bird", "Ice breaker", "Fish dealer", "Night waddler", "Storm walker", "Snow angel", "Belly slider", "Egg whisperer", "Aurora chaser", "Krill magnet", "Iceberg DJ", "Key keeper"];

export interface CardOptions {
  handle: string;
  /** Once minted: the penguin's picture and number. The egg gives way to it. */
  penguin?: { url: string; id: number };
}

export async function drawCard(canvas: HTMLCanvasElement, { handle, penguin }: CardOptions): Promise<void> {
  const [mount, aurora, mark, art] = await Promise.all([load("/ui/bg-mountains.png"), load("/ui/bg-aurora.png"), load("/qwaddle-mark.png"), penguin ? load(penguin.url) : null, font()]);
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext("2d")!;
  g.imageSmoothingEnabled = false;
  g.letterSpacing = "0.02px"; // keeps "fi" two letters
  const roll = dice(handle);
  const pick = <T,>(a: T[]): T => a[Math.floor(roll() * a.length * 0.9999)]!;
  const box = (x: number, y: number, w: number, h: number, c: string) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  const write = (s: string, x: number, y: number, size: number, c: string, { align = "left" as CanvasTextAlign, shade = 0, ink = "#05070f" } = {}) => {
    g.font = `700 ${size}px Card`;
    g.textAlign = align;
    g.fillStyle = ink;
    for (let i = shade; i > 0; i -= 2) g.fillText(s, x + i, y + i);
    g.fillStyle = c;
    g.fillText(s, x, y);
  };
  const sky = pick(SKIES);
  const [shell, spot, dim] = pick(SHELLS) as [string, string, string];
  const code = cardCode(handle);
  const kind = pick(KINDS);
  const [waddle, slide, fish] = [40 + Math.floor(roll() * 59), 40 + Math.floor(roll() * 59), 20 + Math.floor(roll() * 79)];

  // a foil edge: steps of colour that run around the card
  const foil = [sky[3]!, sky[4]!, "#ffffff", spot, sky[2]!];
  for (let i = -H; i < W + H; i += 40) { g.fillStyle = foil[Math.floor((i + H) / 40) % foil.length]!; g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 40, 0); g.lineTo(i + 40 - H, H); g.lineTo(i - H, H); g.fill(); }
  box(28, 28, W - 56, H - 56, "#05070f");
  box(38, 38, W - 76, H - 76, "#0a0e24");

  // the picture
  const P = { x: 58, y: 58, w: 760, h: 784 };
  g.save();
  g.beginPath(); g.rect(P.x, P.y, P.w, P.h); g.clip();
  sky.forEach((c, i) => box(P.x, P.y + i * 110, P.w, 900, c));
  for (let i = 0; i < 46; i++) { const s = roll() > 0.8 ? U * 2 : U; box(P.x + Math.floor(roll() * 150) * U, P.y + Math.floor(roll() * 80) * U, s, s, "#ffffffcc"); }
  g.globalAlpha = 0.9; g.drawImage(aurora, P.x - 200 - roll() * 600, P.y + 10, aurora.width * U, aurora.height * U); g.globalAlpha = 1;
  const moon = { x: P.x + 90 + roll() * 480, y: P.y + 150 };
  box(moon.x, moon.y - 10, 50, 70, "#fff6d8"); box(moon.x - 10, moon.y, 70, 50, "#fff6d8");
  g.drawImage(mount, P.x - roll() * 700, P.y + P.h - 190 - mount.height * U + 60, mount.width * U, mount.height * U);
  const ground = P.y + P.h - 190;
  box(P.x, ground, P.w, 200, "#5b7fb8"); box(P.x, ground, P.w, 10, "#f4faff"); box(P.x, ground + 10, P.w, 10, "#a9c8ee");
  for (let i = 0; i < 9; i++) box(P.x + Math.floor(roll() * 140) * U, ground + 40 + Math.floor(roll() * 24) * U, 30 + Math.floor(roll() * 8) * U, U, "#86a8da");
  const cx = P.x + P.w / 2;
  if (art) {
    // in its frame, hung in the snow
    const k = 17, s = 32 * k;
    box(cx - s / 2 - 22, P.y + 92, s + 44, s + 44, "#05070f"); box(cx - s / 2 - 14, P.y + 100, s + 28, s + 28, spot);
    g.drawImage(art, cx - s / 2, P.y + 114, s, s);
  } else {
    // an egg of their own, spotted like nobody else's
    const k = 16, top = ground + 70 - 29 * k, spots = Array.from({ length: 11 }, () => [3 + roll() * 18, 3 + roll() * 23, 1.4 + roll() * 2.4] as const);
    box(cx - 12 * k, ground + 66, 24 * k, 22, "#3d5f97");
    for (let j = 0; j < 29; j++) for (let i = 0; i < 24; i++) {
      const e = ((i + 0.5 - 12) / (j < 16 ? 10 : 11)) ** 2 + ((j + 0.5 - 16) / (j < 16 ? 15 : 12)) ** 2;
      if (e > 1) continue;
      const light = ((i - 9) / 10) ** 2 + ((j - 12) / 14) ** 2;
      const on = spots.some(([x, y, r]) => (i - x) ** 2 + (j - y) ** 2 < r * r);
      box(cx - 12 * k + i * k, top + j * k, k, k, e > 0.82 ? "#131a3d" : on ? spot : light < 1.05 ? shell : dim);
    }
    // somebody is looking out through a crack
    const up = [2, 1, 0, 1, 0, 0, 1, 0, 1, 0, 2], down = [3, 4, 5, 4, 5, 5, 4, 5, 4, 5, 3];
    for (let i = 0; i < 11; i++) box(cx + (i - 5.5) * k, top + (13 + up[i]!) * k, k, (down[i]! - up[i]!) * k, "#05070f");
    for (const e of [-3.5, 1.5]) { box(cx + e * k, top + 14 * k, 2 * k, 2.6 * k, "#ffffff"); box(cx + (e + 0.9) * k, top + 14.8 * k, k, 1.3 * k, "#05070f"); }
  }
  for (let i = 0; i < 50; i++) { const s = roll() > 0.6 ? U * 2 : U; box(P.x + Math.floor(roll() * 152) * U, P.y + Math.floor(roll() * 156) * U, s, s, "#ffffff"); }
  g.restore();
  const tag = penguin ? `#${penguin.id}` : "Hatching soon";
  g.font = '700 46px Card';
  const tw = g.measureText(tag).width + 48;
  box(P.x + 24, P.y + 24, tw + 8, 76, "#05070f"); box(P.x + 24, P.y + 20, tw, 70, penguin ? "#2bffb0" : "#ffc83d");
  write(tag, P.x + 48, P.y + 71, 46, "#05070f");

  // the right half
  const x = 868, r = W - 78;
  g.drawImage(mark, x, 74, 64, 64);
  write("QWADDLE", x + 82, 124, 54, "#ffffff");
  write("Genesis on X Layer", r, 120, 32, "#93b4e6", { align: "right" });
  box(x, 160, r - x, 4, "#24346b");
  write("Minter card", x, 220, 44, sky[4]!);
  let size = 92;
  do { g.font = `700 ${size}px Card`; size -= 4; } while (g.measureText(`@${handle}`).width > r - x && size > 30);
  write(`@${handle}`, x, 308, size + 4, "#ffffff", { shade: 6, ink: "#1c2b5e" });
  write(kind, x, 368, 44, spot === "#2bffb0" ? "#2bffb0" : "#ffc83d");
  const stats: [string, number, string?][] = [["Waddle", waddle], ["Belly slide", slide], ["Fish found", fish], ["Key safety", 100, "MAX"]];
  stats.forEach(([name, n, word], i) => {
    const y = 448 + i * 66;
    write(name, x, y, 36, "#c5dcff");
    const bx = x + 220, n10 = 20, bw = (r - bx - 100) / n10;
    for (let k = 0; k < n10; k++) box(bx + k * bw, y - 28, bw - 5, 30, k < Math.round((n / 100) * n10) ? (word ? "#2bffb0" : [sky[3]!, sky[4]!][k % 2]!) : "#18224d");
    write(word ?? String(n), r, y, 40, word ? "#2bffb0" : "#ffffff", { align: "right" });
  });
  box(x, 684, r - x, 4, "#24346b");
  // the code, and the same code as bars
  write(code, x, 762, 64, "#ffffff");
  g.font = "700 64px Card";
  let bar = x + g.measureText(code).width + 34;
  for (const ch of cardSeed(handle).slice(2, 44)) { const v = parseInt(ch, 16); const w = 4 + (v % 3) * 4; if (bar + w > r) break; box(bar, 712, w, 54, "#c5dcff"); bar += w + 4 + (v >> 2) * 2; }
  write(penguin ? "Safe in its Nest." : "Free mint. Free gas.", x, 824, 34, "#93b4e6");
  write("qwaddle.app", r, 824, 34, "#ffc83d", { align: "right" });
}
