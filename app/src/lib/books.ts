/**
 * A collection's art, whichever of the three contracts keeps it: pixel layers drawn here from a
 * seed, finished images read whole from X Layer, or metadata that lives on IPFS.
 * Art never changes once a collection is sealed, so everything is read once.
 */
import { collectionAbi, galleryAbi, layersAbi, remoteAbi } from "@qwaddle/nest/abi";
import type { Address } from "viem";
import { artKey, draw, layerOf, paletteOf, traitsOf, type Schema } from "./art";
import { getDeployment, reader } from "./chain";
import { same, type Token } from "./data";

export interface Piece {
  name: string;
  traits: { name: string; value: string }[];
  copies: number;
  upTo: number;
}
export type Book =
  | { kind: "layers"; schema: Schema }
  | { kind: "gallery"; pieces: Piece[]; total: number; having: Map<string, number> }
  | { kind: "remote"; base: string; suffix: string };

/** A trait of a token, and how many in a hundred have it. */
export interface TokenTrait {
  name: string;
  value: string;
  percent: number | null;
}

const traitKey = (t: { name: string; value: string }) => `${t.name}\n${t.value}`;

const books = new Map<string, Promise<Book>>();
export function book(address: Address): Promise<Book> {
  const key = artKey(address);
  if (!books.has(key)) {
    const load = open(address);
    load.catch(() => books.delete(key));
    books.set(key, load);
  }
  return books.get(key)!;
}

async function open(address: Address): Promise<Book> {
  const d = await getDeployment();
  const art = await reader.readContract({ address, abi: collectionAbi, functionName: "art" });
  if (same(art, d.gallery)) {
    const g = { address: d.gallery, abi: galleryAbi } as const;
    const n = Number(await reader.readContract({ ...g, functionName: "count", args: [address] }));
    const pages = await Promise.all(
      Array.from({ length: Math.ceil(n / 250) }, (_, i) => reader.readContract({ ...g, functionName: "labels", args: [address, BigInt(i * 250), BigInt((i + 1) * 250)] })),
    );
    let upTo = 0;
    const pieces = pages.flat().map((l) => ({ name: l.name, copies: l.copies, upTo: (upTo += l.copies), traits: l.traits.map((t, i) => ({ name: t, value: l.values[i]! })) }));
    const having = new Map<string, number>();
    for (const p of pieces) for (const k of new Set(p.traits.map(traitKey))) having.set(k, (having.get(k) ?? 0) + p.copies);
    return { kind: "gallery", pieces, total: upTo, having };
  }
  if (same(art, d.remote)) {
    const [base, suffix] = await reader.readContract({ address: d.remote, abi: remoteAbi, functionName: "placeOf", args: [address] });
    return { kind: "remote", base, suffix };
  }
  const l = { address: d.layers, abi: layersAbi } as const;
  const [rgb, n] = await Promise.all([
    reader.readContract({ ...l, functionName: "paletteOf", args: [address] }),
    reader.readContract({ ...l, functionName: "categoryCount", args: [address] }),
  ]);
  const categories = await Promise.all(
    Array.from({ length: Number(n) }, async (_, i) => {
      const cat = await reader.readContract({ ...l, functionName: "category", args: [address, BigInt(i)] });
      const layers = await Promise.all(cat.traits.map((__, t) => reader.readContract({ ...l, functionName: "layer", args: [address, BigInt(i), BigInt(t)] })));
      return { name: cat.name, totalWeight: cat.totalWeight, traits: cat.traits.map((t, k) => ({ name: t.name, weight: t.weight, layer: layerOf(layers[k]!) })) };
    }),
  );
  return { kind: "layers", schema: { palette: paletteOf(rgb), categories } };
}

// --------------------------------------------------------------- pictures

const pictures = new Map<string, Promise<string>>();
const once = (key: string, load: () => Promise<string>) => {
  if (!pictures.has(key)) {
    const p = load();
    p.catch(() => pictures.delete(key));
    pictures.set(key, p);
  }
  return pictures.get(key)!;
};

function pieceOf(b: Extract<Book, { kind: "gallery" }>, slot: number): number {
  let [low, high] = [0, b.pieces.length];
  while (low < high) {
    const mid = (low + high) >> 1;
    if (b.pieces[mid]!.upTo >= slot) high = mid;
    else low = mid + 1;
  }
  return low;
}
/** A few bytes can claim to be a picture of a billion pixels, which would freeze the page that opens it. */
export function tooWide(uri: string): boolean {
  const b = Uint8Array.from(atob(uri.slice(uri.indexOf(",") + 1)), (c) => c.charCodeAt(0));
  const v = new DataView(b.buffer);
  const tag = (at: number) => String.fromCharCode(...b.slice(at, at + 4));
  let [w, h] = [0, 0];
  if (b[0] === 0x89) [w, h] = [v.getUint32(16), v.getUint32(20)];
  else if (b[0] === 0x47) [w, h] = [v.getUint16(6, true), v.getUint16(8, true)];
  else if (tag(12) === "VP8X") [w, h] = [(v.getUint32(24, true) & 0xffffff) + 1, (v.getUint32(26, true) >> 8) + 1];
  else if (tag(12) === "VP8 ") [w, h] = [v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff];
  else if (tag(12) === "VP8L") [w, h] = [(v.getUint32(21, true) & 0x3fff) + 1, ((v.getUint32(21, true) >>> 14) & 0x3fff) + 1];
  else if (b[0] === 0xff) {
    for (let i = 2; i + 9 < b.length && b[i] === 0xff; i += 2 + v.getUint16(i + 2)) {
      const m = b[i + 1]!;
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) { [h, w] = [v.getUint16(i + 5), v.getUint16(i + 7)]; break; }
    }
  }
  return w > 4096 || h > 4096;
}
const fromGallery = (address: Address, i: number) =>
  once(`${artKey(address)}/${i}`, async () => {
    const d = await getDeployment();
    const uri = await reader.readContract({ address: d.gallery, abi: galleryAbi, functionName: "imageURI", args: [address, BigInt(i)] });
    return tooWide(uri) ? "" : uri;
  });

/** Public gateways this site may read; see the content policy in vite.config.ts. */
export const viaGateway = (uri: string) =>
  uri.startsWith("ipfs://") ? `https://ipfs.io/ipfs/${uri.slice(7).replace(/^ipfs\//, "")}` : uri.startsWith("ar://") ? `https://arweave.net/${uri.slice(5)}` : uri;
interface Metadata { name?: string; image?: string; attributes?: { trait_type?: string; value?: unknown }[] }
const metadata = new Map<string, Promise<Metadata>>();
export function remoteMetadata(uri: string): Promise<Metadata> {
  if (!metadata.has(uri)) {
    const p = fetch(viaGateway(uri)).then(async (r) => {
      if (!r.ok || !r.body) throw new Error("The metadata did not load");
      let text = "";
      const [read, utf8] = [r.body.getReader(), new TextDecoder()];
      for (let part = await read.read(); !part.done; part = await read.read()) {
        text += utf8.decode(part.value, { stream: true });
        if (text.length > 256_000) { void read.cancel(); throw new Error("The metadata is too large"); }
      }
      return JSON.parse(text) as Metadata;
    });
    p.catch(() => metadata.delete(uri));
    metadata.set(uri, p);
  }
  return metadata.get(uri)!;
}
const fromRemote = async (b: Extract<Book, { kind: "remote" }>, n: number) => viaGateway((await remoteMetadata(`${b.base}${n}${b.suffix}`)).image ?? "");

/** The picture of a token whose art is known; null while it waits for its block. */
export async function picture(address: Address, t: Pick<Token, "seed" | "slot">): Promise<string | null> {
  if (!t.seed) return null;
  const b = await book(address);
  if (b.kind === "layers") return draw(b.schema, traitsOf(b.schema, t.seed), artKey(address));
  if (b.kind === "gallery") return fromGallery(address, pieceOf(b, t.slot));
  return fromRemote(b, t.slot);
}

/** One picture for the whole collection: its most common traits stacked, or its first piece. */
export async function cover(address: Address): Promise<string> {
  const d = await getDeployment();
  if (same(await reader.readContract({ address, abi: collectionAbi, functionName: "art" }), d.gallery)) return fromGallery(address, 0); // without reading all its labels
  const b = await book(address);
  if (b.kind === "gallery") return fromGallery(address, 0);
  if (b.kind === "remote") return fromRemote(b, 1);
  const pick = b.schema.categories.map((c) => c.traits.reduce((best, t, i) => (t.weight > c.traits[best]!.weight ? i : best), 0));
  return draw(b.schema, pick, artKey(address));
}

// ----------------------------------------------------------------- traits

export function tokenTraits(b: Book, t: Pick<Token, "seed" | "slot">): TokenTrait[] {
  if (!t.seed) return [];
  if (b.kind === "layers") {
    const idx = traitsOf(b.schema, t.seed);
    return b.schema.categories.map((c, i) => ({ name: c.name, value: c.traits[idx[i]!]!.name, percent: (c.traits[idx[i]!]!.weight / c.totalWeight) * 100 }));
  }
  if (b.kind === "gallery") {
    const p = b.pieces[pieceOf(b, t.slot)];
    return (p?.traits ?? []).map((x) => ({ ...x, percent: share(b, x) }));
  }
  return [];
}
const share = (b: Extract<Book, { kind: "gallery" }>, x: { name: string; value: string }) => ((b.having.get(traitKey(x)) ?? 0) / b.total) * 100;

/** Every trait a filter can offer. */
export function allTraits(b: Book): { name: string; value: string }[] {
  if (b.kind === "layers") return b.schema.categories.flatMap((c) => c.traits.map((t) => ({ name: c.name, value: t.name })));
  if (b.kind === "remote") return [];
  const seen = new Map<string, { name: string; value: string }>();
  for (const p of b.pieces) for (const t of p.traits) seen.set(traitKey(t), t);
  return [...seen.values()].sort((a, z) => a.name.localeCompare(z.name) || a.value.localeCompare(z.value));
}

/** A one-of-one keeps the name its creator gave it. */
export function tokenName(collection: string, id: number, b?: Book, t?: Pick<Token, "seed" | "slot">): string {
  if (b?.kind !== "gallery" || !t?.seed) return `${collection} #${id}`;
  const p = b.pieces[pieceOf(b, t.slot)];
  return !p?.name ? `${collection} #${id}` : p.copies === 1 ? p.name : `${p.name} #${id}`;
}
