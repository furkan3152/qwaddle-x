/**
 * From a draft to a sealed collection: the list of steps, what they will cost, and how to go on
 * after an interruption. Progress is read from the chain, never guessed.
 */
import { collectionAbi, galleryAbi, layersAbi, qwaddleAbi, remoteAbi } from "@qwaddle/nest/abi";
import type { Call } from "@qwaddle/nest";
import { concat, size, type Address, type Hex } from "viem";
import { getDeployment, reader } from "./chain";
import { call } from "./nest";
import { contractPiece, parts, type PieceDraft } from "./pieces";
import { LIST_BATCH } from "./sale";
import { encode, type CategoryDraft } from "./studio";

export type ArtDraft =
  | { kind: "gallery"; pieces: PieceDraft[] }
  | { kind: "layers"; categories: CategoryDraft[] }
  | { kind: "remote"; base: string; suffix: string };

/**
 * Bytes of calls per transaction. Storing 60 KB takes about 14 million gas, which stays below the
 * 16.7 million a single transaction may use after Ethereum's Osaka upgrade.
 */
const ROOM = 60_000;
const weigh = (c: Call) => size(c.data) + 300;

/** What the chain already has of a collection that is being uploaded. */
export interface Progress { pieces: number; lastParts: number; palette: boolean; categories: number[]; remote: boolean; listed: number; isSealed: boolean }
const NOTHING: Progress = { pieces: 0, lastParts: 0, palette: false, categories: [], remote: false, listed: 0, isSealed: false };

export async function progressOf(at: Address, kind: ArtDraft["kind"]): Promise<Progress> {
  const d = await getDeployment();
  const c = { address: at, abi: collectionAbi } as const;
  const [isSealed, lists] = await Promise.all([reader.readContract({ ...c, functionName: "isSealed" }), reader.readContract({ ...c, functionName: "listParts" })]);
  const base = { ...NOTHING, isSealed, listed: Number(lists) };
  if (kind === "gallery") {
    const g = { address: d.gallery, abi: galleryAbi } as const;
    const pieces = Number(await reader.readContract({ ...g, functionName: "count", args: [at] }));
    return { ...base, pieces, lastParts: pieces ? Number(await reader.readContract({ ...g, functionName: "partCount", args: [at, BigInt(pieces - 1)] })) : 0 };
  }
  if (kind === "remote") return { ...base, remote: !!(await reader.readContract({ address: d.remote, abi: remoteAbi, functionName: "placeOf", args: [at] }))[0] };
  const l = { address: d.layers, abi: layersAbi } as const;
  const [palette, n] = await Promise.all([reader.readContract({ ...l, functionName: "paletteOf", args: [at] }), reader.readContract({ ...l, functionName: "categoryCount", args: [at] })]);
  const cats = await Promise.all(Array.from({ length: Number(n) }, (_, i) => reader.readContract({ ...l, functionName: "category", args: [at, BigInt(i)] })));
  return { ...base, palette: palette !== "0x", categories: cats.map((x) => x.traits.length) };
}

/** The transactions still to send, each a list of calls the Nest signs as one. */
export async function plan(at: Address, art: ArtDraft, holders: Address[], done: Progress = NOTHING): Promise<Call[][]> {
  if (done.isSealed) return [];
  const d = await getDeployment();
  const calls: Call[] = [];
  if (art.kind === "gallery") {
    // A group of small pieces shares one call; the parts of a large one follow it directly.
    let group: ReturnType<typeof contractPiece>[] = [];
    let weight = 0;
    const flush = () => { if (group.length) calls.push(call(d.gallery, galleryAbi, "add", [at, group])); group = []; weight = 0; };
    const rest = (all: Hex[], from: number) => { for (const p of all.slice(from)) calls.push(call(d.gallery, galleryAbi, "addPart", [at, p])); };
    if (done.pieces) rest(parts(art.pieces[done.pieces - 1]!.image), done.lastParts);
    for (const p of art.pieces.slice(done.pieces)) {
      const all = parts(p.image);
      if (weight + size(all[0]!) > ROOM * 0.9) flush();
      group.push(contractPiece(p, all[0]!));
      weight += size(all[0]!) + 700;
      if (all.length > 1) { flush(); rest(all, 1); }
    }
    flush();
  } else if (art.kind === "remote") {
    if (!done.remote) calls.push(call(d.remote, remoteAbi, "set", [at, art.base, art.suffix]));
  } else {
    const { palette, categories } = encode(art.categories);
    if (!done.palette) calls.push(call(d.layers, layersAbi, "setPalette", [at, palette]));
    for (const c of categories.slice(done.categories.length)) calls.push(call(d.layers, layersAbi, "addCategory", [at, c.name]));
    categories.forEach((c, i) => {
      for (const t of c.traits.slice(done.categories[i] ?? 0)) calls.push(call(d.layers, layersAbi, "addTraits", [at, BigInt(i), [t.name], [t.weight], [t.layer]]));
    });
  }
  // The holder list goes on chain too, so each of them can find their proof without a server.
  for (let i = done.listed * LIST_BATCH; i < holders.length; i += LIST_BATCH) calls.push(call(at, collectionAbi, "publishList", [concat(holders.slice(i, i + LIST_BATCH))]));
  calls.push(call(at, collectionAbi, "seal"));

  const batches: Call[][] = [[]];
  let weight = 0;
  let work = 0;
  for (const c of calls) {
    if (batches.at(-1)!.length && (weight + weigh(c) > ROOM || work >= 40)) { batches.push([]); weight = work = 0; }
    batches.at(-1)!.push(c);
    weight += weigh(c);
    work++;
  }
  return batches;
}

/** Gas for everything, from measured costs: 200 per stored byte, 16 per byte sent, and the fixed parts. */
export function gasFor(batches: Call[][], pieces: number): bigint {
  const bytes = batches.flat().reduce((s, c) => s + size(c.data), 0);
  return 900_000n + BigInt(batches.length) * 230_000n + BigInt(bytes) * 225n + BigInt(pieces) * 230_000n;
}

export const createCall = (hub: Address, config: object): Call => call(hub, qwaddleAbi, "createCollection", [config]);
