/**
 * Pixel layers being drafted, and the encoding the contract stores (a palette of up to 255
 * colours, each layer as run-length pairs), plus the checks every kind of draft shares.
 */
import { toHex, type Hex } from "viem";
import type { ArtDraft } from "./launch";

export const SIZE = 32;
export const PIXELS = SIZE * SIZE;
export const LIMITS = { categories: 16, traits: 64, name: 32, weight: 65_535, colours: 255, colName: 48, symbol: 12, description: 1000, supply: 10_000 };

/** -1 is transparent, otherwise 0xRRGGBB. */
export type Pixels = Int32Array;
const blank = () => new Int32Array(PIXELS).fill(-1);

export interface TraitDraft { id: string; name: string; weight: number; pixels: Pixels }
export interface CategoryDraft { id: string; name: string; traits: TraitDraft[] }
export const uid = () => Math.random().toString(36).slice(2, 10);

const PRINTABLE = /^[\x20-\x7e]*$/;
export function textError(s: string, min: number, max: number, what: string): string | null {
  if (s.length < min) return `${what} is missing`;
  if (s.length > max) return `${what} is longer than ${max} characters`;
  if (!PRINTABLE.test(s) || s.includes('"') || s.includes("\\")) return `${what}: use plain letters, without accents, emoji, line breaks or double quotes`;
  return null;
}

export function palette(cats: CategoryDraft[]): number[] {
  const set = new Set<number>();
  for (const c of cats) for (const t of c.traits) for (const p of t.pixels) if (p >= 0) set.add(p);
  return [...set].sort((a, b) => a - b);
}

export function rle(pixels: Pixels, index: Map<number, number>): Hex {
  const out: number[] = [];
  let i = 0;
  while (i < PIXELS) {
    const v = pixels[i]!;
    let n = 1;
    while (i + n < PIXELS && pixels[i + n] === v && n < 255) n++;
    out.push(n, v < 0 ? 0 : index.get(v)!);
    i += n;
  }
  return toHex(Uint8Array.from(out));
}

export function encode(cats: CategoryDraft[]) {
  const pal = palette(cats);
  const index = new Map(pal.map((c, i) => [c, i + 1]));
  return {
    palette: toHex(Uint8Array.from(pal.flatMap((c) => [(c >> 16) & 255, (c >> 8) & 255, c & 255]))) as Hex,
    categories: cats.map((c) => ({ name: c.name, traits: c.traits.map((t) => ({ name: t.name, weight: t.weight, layer: rle(t.pixels, index) })) })),
  };
}

/** Merges the two closest colours until at most `max` remain. */
export function reduceColours(cats: CategoryDraft[], max = LIMITS.colours): CategoryDraft[] {
  let pal = palette(cats);
  if (pal.length <= max) return cats;
  const rgb = (c: number) => [(c >> 16) & 255, (c >> 8) & 255, c & 255] as const;
  const map = new Map<number, number>(pal.map((c) => [c, c]));
  while (pal.length > max) {
    let best = [0, 1, Infinity] as [number, number, number];
    for (let i = 0; i < pal.length; i++) {
      const a = rgb(pal[i]!);
      for (let j = i + 1; j < pal.length; j++) {
        const b = rgb(pal[j]!);
        const dist = (a[0] - b[0]) ** 2 * 2 + (a[1] - b[1]) ** 2 * 4 + (a[2] - b[2]) ** 2 * 3;
        if (dist < best[2]) best = [i, j, dist];
      }
    }
    const [keep, drop] = [pal[best[0]]!, pal[best[1]]!];
    for (const [k, v] of map) if (v === drop) map.set(k, keep);
    pal = pal.filter((c) => c !== drop);
  }
  return cats.map((c) => ({ ...c, traits: c.traits.map((t) => ({ ...t, pixels: t.pixels.map((p) => (p < 0 ? p : map.get(p)!)) as Pixels })) }));
}

/** Imports a PNG/GIF/WebP as a 32x32 layer: one sample per cell, alpha < 128 is transparent. */
export async function importImage(file: Blob): Promise<Pixels> {
  const bmp = await createImageBitmap(file);
  const canvas = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bmp, 0, 0);
  const { data } = ctx.getImageData(0, 0, bmp.width, bmp.height);
  const out = blank();
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const sx = Math.min(bmp.width - 1, Math.floor(((x + 0.5) * bmp.width) / SIZE));
      const sy = Math.min(bmp.height - 1, Math.floor(((y + 0.5) * bmp.height) / SIZE));
      const o = (sy * bmp.width + sx) * 4;
      if (data[o + 3]! >= 128) out[y * SIZE + x] = (data[o]! << 16) | (data[o + 1]! << 8) | data[o + 2]!;
    }
  }
  bmp.close();
  return out;
}

/** Told while typing, so nobody finds out at the end. */
export const plainNote = (s: string) => (PRINTABLE.test(s) && !/["\\]/.test(s) ? null : "Names and descriptions on chain take plain letters only: no accents, emoji, line breaks or double quotes.");

export function picture(layers: Pixels[]): string {
  const c = document.createElement("canvas");
  c.width = c.height = SIZE;
  const g = c.getContext("2d")!;
  for (const l of layers) l.forEach((p, i) => { if (p >= 0) { g.fillStyle = `#${p.toString(16).padStart(6, "0")}`; g.fillRect(i % SIZE, i >> 5, 1, 1); } });
  return c.toDataURL();
}

export function samples(cats: CategoryDraft[], n: number): string[] {
  const full = cats.filter((c) => c.traits.length);
  if (!full.length) return [];
  return Array.from({ length: n }, () => picture(full.map((c) => {
    let r = Math.random() * c.traits.reduce((s, t) => s + (t.weight || 0), 0);
    return (c.traits.find((t) => (r -= t.weight || 0) < 0) ?? c.traits[0]!).pixels;
  })));
}
export const combinations = (cats: CategoryDraft[]) => cats.reduce((n, c) => n * Math.max(1, c.traits.length), 1);

/** A tiny set to look at before drawing one's own: three grounds, two fish, three crowns. */
export function sampleSet(): CategoryDraft[] {
  const make = (f: (x: number, y: number) => number) => Int32Array.from({ length: PIXELS }, (_, i) => f(i % SIZE, i >> 5));
  const t = (name: string, weight: number, f: (x: number, y: number) => number) => ({ id: uid(), name, weight, pixels: make(f) });
  const ground = (a: number, b: number) => (_: number, y: number) => (y > 24 ? b : a);
  const fish = (skin: number) => (x: number, y: number) => {
    const body = ((x - 15) / 10) ** 2 + ((y - 16) / 6) ** 2 < 1;
    const tail = x >= 23 && x < 29 && Math.abs(y - 16) < x - 21;
    return body && x === 9 && y === 14 ? 0x0a0e24 : body ? (y > 18 ? 0xf5fbff : skin) : tail ? skin : -1;
  };
  const crown = (c: number) => (x: number, y: number) => (x > 9 && x < 19 && (y === 9 || y === 10 || (y === 8 && x % 3 === 1)) ? c : -1);
  return [
    { id: uid(), name: "Water", traits: [t("Day", 10, ground(0x6cb4ec, 0x2d5aa8)), t("Night", 6, ground(0x1c2b5e, 0x0f1736)), t("Dusk", 3, ground(0xff9a3c, 0x8c2b42))] },
    { id: uid(), name: "Fish", traits: [t("Orange", 10, fish(0xff9a3c)), t("Green", 5, fish(0x2bffb0))] },
    { id: uid(), name: "Crown", traits: [t("None", 12, () => -1), t("Gold", 2, crown(0xffd24a)), t("Ice", 1, crown(0xcfe9fb))] },
  ];
}

/** The same rule as Remote.sol: the address must name its own content, so nobody can swap it later. */
const FOLDER = /^(ipfs:\/\/[\w-]{46,}|ar:\/\/[\w-]{43})(\/([\w-]+(\.[\w-]+)*)?)*$/;

export function artProblems(art: ArtDraft): string[] {
  const out: (string | null | false)[] = [];
  if (art.kind === "gallery") {
    out.push(!art.pieces.length && "Add at least one image");
    for (const p of art.pieces) {
      out.push(p.traits.length > 24 && `${p.name || p.file} has ${p.traits.length} traits; the limit is 24`);
      for (const t of p.traits) out.push(...traitProblems(t.name, t.value, p.name || p.file));
      out.push(p.name ? textError(p.name, 1, 64, "An image name") : null);
    }
  } else if (art.kind === "remote") {
    out.push(!FOLDER.test(art.base) && "Paste the address of your metadata folder: ipfs://, the long folder code, then /", art.base.length > 200 && "That address is too long", !/^[\w.-]{0,12}$/.test(art.suffix) && "The file ending is something like .json");
  } else {
    const colours = palette(art.categories).length;
    out.push(!art.categories.length && "Add your first layer of art", colours > LIMITS.colours && `${colours} colours; the limit is ${LIMITS.colours}`);
    for (const c of art.categories) {
      out.push(...traitProblems(c.name, "x", "Layer"), !c.traits.length && `"${c.name}" has no images`);
      for (const t of c.traits) out.push(textError(t.name, 1, LIMITS.name, `A trait in "${c.name}"`), !(t.weight >= 1 && t.weight <= LIMITS.weight && Number.isInteger(t.weight)) && `The weight of "${t.name}" must be a whole number above 0`);
    }
  }
  return [...new Set(out.filter((x): x is string => !!x))];
}
/** A link shown on the collection's page. No user names in it: "https://okx.com@other.site" opens other.site. */
export function linkError(link: string): string | null {
  if (!link) return null;
  try {
    const u = new URL(link);
    return u.protocol === "https:" && !u.username && !u.password && link.length <= 200 ? null : "Use a plain link that starts with https://";
  } catch {
    return "The link must start with https://";
  }
}
const traitProblems = (name: string, value: string, where: string) => [
  textError(name, 1, 32, `${where}: a trait name`), textError(value, 1, 64, `${where}: a trait value`),
  /quantum/i.test(name) && `${where}: a trait name cannot mention "quantum", because Qwaddle writes the quantum history itself`,
];
