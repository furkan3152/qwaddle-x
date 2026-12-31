/**
 * Finished images on their way to X Layer: checked, stripped of hidden data, made small enough,
 * and named from the file or from a CSV.
 */
import { toHex, type Hex } from "viem";

/** Contract code holds 24 KB; an image may use up to eight pieces of it. */
export const PART = 24_000;
export const QUALITY = {
  small: { label: "Small", bytes: PART, side: 640, hint: "Up to 24 KB each. Good for most art." },
  sharp: { label: "Sharp", bytes: 3 * PART, side: 1000, hint: "Up to 72 KB each. Costs about three times as much." },
} as const;
export type Quality = keyof typeof QUALITY;
export const MAX_PIECES = 10_000;
/** A moving GIF cannot be made smaller here, so it goes in as it is or not at all. */
const MAX_GIF = 8 * PART;

export interface PieceDraft {
  id: string;
  /** File name without its ending; a CSV finds its rows by it. */
  file: string;
  name: string;
  copies: number;
  traits: { name: string; value: string }[];
  /** What the creator chose, kept so the quality can change later. */
  source: Blob;
  image: Uint8Array;
  type: string;
  /** Of the finished bytes, to notice the same image twice. */
  hash: string;
  note?: string;
}

const uid = () => crypto.randomUUID().slice(0, 8);
const digest = async (b: Uint8Array) => toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", b as BufferSource))).slice(2, 34);
/** Plain letters only: this text ends up inside JSON on chain. */
export const plain = (s: string, max: number) =>
  s.normalize("NFKD").replace(/[ıİ]/g, "i").replace(/[^\x20-\x7e]/g, "").replace(/["\\]/g, "'").replace(/\s+/g, " ").trim().slice(0, max);

const isAnimatedGif = (b: Uint8Array) => {
  let frames = 0;
  for (let i = 0; i < b.length - 3 && frames < 2; i++) if (b[i] === 0x21 && b[i + 1] === 0xf9 && b[i + 2] === 0x04) frames++;
  return frames > 1;
};

export class BadImage extends Error {}

/** Redraws the picture, so nothing hidden in the file (place, camera, author) reaches the chain. */
export async function fit(source: Blob, quality: Quality): Promise<{ image: Uint8Array; type: string; note?: string }> {
  const { bytes, side } = QUALITY[quality];
  const raw = new Uint8Array(await source.arrayBuffer());
  if (raw[0] === 0x47 && raw[1] === 0x49 && raw[2] === 0x46 && isAnimatedGif(raw)) {
    if (raw.length <= MAX_GIF) return { image: raw, type: "image/gif", note: "Moves" };
    const still = await redraw(source, bytes, side);
    return { ...still, note: `Only its first picture: a moving GIF must be under ${MAX_GIF / 1000} KB` };
  }
  return redraw(source, bytes, side);
}

async function redraw(source: Blob, bytes: number, side: number): Promise<{ image: Uint8Array; type: string }> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(source);
  } catch {
    throw new BadImage("This file is not a picture a browser can open. Use PNG, JPG, GIF or WebP.");
  }
  try {
    const pixelArt = Math.max(bmp.width, bmp.height) <= 128;
    for (let scale = Math.min(1, side / Math.max(bmp.width, bmp.height)); ; scale *= 0.8) {
      const w = Math.max(1, Math.round(bmp.width * scale));
      const h = Math.max(1, Math.round(bmp.height * scale));
      const c = new OffscreenCanvas(w, h);
      const g = c.getContext("2d")!;
      g.imageSmoothingQuality = "high";
      g.drawImage(bmp, 0, 0, w, h);
      // Few colours: keep every pixel exact. Anything else: the best quality that fits.
      const png = pixelArt || w * h <= 65_536 ? await c.convertToBlob({ type: "image/png" }) : null;
      if (png && png.size <= bytes) return { image: new Uint8Array(await png.arrayBuffer()), type: "image/png" };
      for (const q of [0.92, 0.85, 0.75, 0.65, 0.55]) {
        const webp = await c.convertToBlob({ type: "image/webp", quality: q });
        // Browsers that cannot write WebP answer with PNG; JPEG is their next best.
        const out = webp.type === "image/webp" ? webp : await jpeg(c, q);
        if (out.size <= bytes) return { image: new Uint8Array(await out.arrayBuffer()), type: out.type };
      }
      if (w < 200) throw new BadImage("This picture cannot be made small enough");
    }
  } finally {
    bmp.close();
  }
}
/** JPEG has no transparency, so it gets a white ground instead of a black one. */
async function jpeg(c: OffscreenCanvas, quality: number) {
  const d = new OffscreenCanvas(c.width, c.height);
  const g = d.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(c, 0, 0);
  return d.convertToBlob({ type: "image/jpeg", quality });
}

export async function makePiece(file: File, quality: Quality): Promise<PieceDraft> {
  const { image, type, note } = await fit(file, quality);
  const base = file.name.replace(/\.[^.]+$/, "");
  // "12" or "image_0012" is a number, not a name.
  const name = /^\W*(img|image|nft|token|dsc|pxl|photo|screenshot)?[\W_]*\d+\W*$/i.test(base) ? "" : plain(base.replace(/[_-]+/g, " "), 64);
  return { id: uid(), file: base, name, copies: 1, traits: [], source: file, image, type, hash: await digest(image), note };
}

export const natural = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true, sensitivity: "base" });

// -------------------------------------------------------------------- CSV

/** Reads rows with quotes, commas or semicolons, as spreadsheets write them. */
export function parseCsv(text: string): string[][] {
  const sep = (text.split("\n", 1)[0]!.match(/;/g)?.length ?? 0) > (text.split("\n", 1)[0]!.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [[]];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n");
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep || c === "\n") {
      rows.at(-1)!.push(cell.trim());
      cell = "";
      if (c === "\n") rows.push([]);
    } else cell += c;
  }
  rows.at(-1)!.push(cell.trim());
  return rows.filter((r) => r.some(Boolean));
}

/** Columns: file (or number), name, copies, and every other column is a trait. */
export function applyCsv(pieces: PieceDraft[], text: string): { pieces: PieceDraft[]; matched: number; missing: string[] } {
  const [head = [], ...rows] = parseCsv(text);
  const find = (...names: string[]) => head.findIndex((h) => names.includes(h.toLowerCase().trim()));
  const key = Math.max(0, find("file", "file name", "filename", "file_name", "image", "id", "token id", "tokenid", "token_id", "number"));
  const nameAt = find("name", "title");
  const copiesAt = find("copies", "supply", "quantity", "editions");
  const skip = new Set([key, nameAt, copiesAt, find("description")]);
  const byFile = new Map(rows.map((r) => [(r[key] ?? "").replace(/\.[^.]+$/, "").toLowerCase(), r]));
  const used = new Set<string>();
  const out = pieces.map((p) => {
    const k = p.file.toLowerCase();
    const r = byFile.get(k);
    if (!r) return p;
    used.add(k);
    const copies = copiesAt >= 0 ? Number(r[copiesAt]) : NaN;
    const traits = head.map((h, i) => ({ name: plain(h.replace(/^attributes\[(.+)\]$/i, "$1"), 32), value: plain(r[i] ?? "", 64), i })).filter((t) => !skip.has(t.i) && t.name && t.value);
    return { ...p, name: nameAt >= 0 && r[nameAt] ? plain(r[nameAt]!, 64) : p.name, copies: Number.isInteger(copies) && copies > 0 ? copies : p.copies, traits: traits.map(({ name, value }) => ({ name, value })) };
  });
  return { pieces: out, matched: used.size, missing: [...byFile.keys()].filter((k) => k && !used.has(k)) };
}

// ------------------------------------------------------------ to the chain

export const parts = (image: Uint8Array): Hex[] => Array.from({ length: Math.ceil(image.length / PART) }, (_, i) => toHex(image.slice(i * PART, (i + 1) * PART)));
export const contractPiece = (p: PieceDraft, first: Hex) => ({ name: p.name, traits: p.traits.map((t) => t.name), values: p.traits.map((t) => t.value), copies: p.copies, image: first });
