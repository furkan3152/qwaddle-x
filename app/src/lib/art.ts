/** Draws tokens in the browser from what the collection contract stores: palette, layers, seed. */
import { encodeAbiParameters, keccak256, toBytes, type Address, type Hex } from "viem";

export interface Trait {
  name: string;
  weight: number;
  layer: Uint8Array;
}
export interface Category {
  name: string;
  totalWeight: number;
  traits: Trait[];
}
export interface Schema {
  palette: string[];
  categories: Category[];
}

/** Same draw as Collection.traitsOf. */
export function traitsOf(schema: Schema, seed: Hex): number[] {
  return schema.categories.map((cat, c) => {
    const h = keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "uint256" }], [seed, BigInt(c)]));
    let r = Number(BigInt(h) % BigInt(cat.totalWeight));
    let t = 0;
    while (r >= cat.traits[t]!.weight) r -= cat.traits[t++]!.weight;
    return t;
  });
}

const cache = new Map<string, string>();

/** A PNG data URL, 32x32, meant to be scaled with image-rendering: pixelated. */
export function draw(schema: Schema, pick: number[], key?: string): string {
  const id = key ? `${key}:${pick.join(".")}` : null;
  if (id && cache.has(id)) return cache.get(id)!;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 32;
  const g = canvas.getContext("2d")!;
  schema.categories.forEach((cat, c) => {
    const rle = cat.traits[pick[c]!]?.layer;
    if (!rle) return;
    let pos = 0;
    for (let i = 0; i < rle.length; i += 2) {
      let n = rle[i]!;
      const colour = rle[i + 1]!;
      if (colour) g.fillStyle = schema.palette[colour - 1]!;
      while (n > 0) {
        const x = pos % 32;
        const w = Math.min(n, 32 - x);
        if (colour) g.fillRect(x, pos >> 5, w, 1);
        pos += w;
        n -= w;
      }
    }
  });
  const url = canvas.toDataURL();
  if (id) cache.set(id, url);
  return url;
}

export const paletteOf = (rgb: Hex): string[] => rgb.slice(2).match(/.{6}/g)?.map((c) => `#${c}`) ?? [];
export const layerOf = (hex: Hex): Uint8Array => toBytes(hex);
export const artKey = (collection: Address) => collection.toLowerCase();
