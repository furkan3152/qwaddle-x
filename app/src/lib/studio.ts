/**
 * A collection being drafted: details and 32x32 pixel layers, and the encoding the contract
 * stores (palette of up to 255 colours, each layer as run-length pairs).
 */
import { toHex, type Hex } from "viem";

export const SIZE = 32;
export const PIXELS = SIZE * SIZE;
export const LIMITS = { categories: 16, traits: 64, name: 32, weight: 65_535, colours: 255, colName: 48, symbol: 12, description: 500, supply: 10_000 };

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
  if (!PRINTABLE.test(s) || s.includes('"') || s.includes("\\")) return `${what}: plain English letters only, no quotes or backslashes`;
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
