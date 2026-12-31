/** How a collection sells, as a creator thinks about it, and the terms the contract keeps. */
import { formatEther, isAddress, zeroHash, type Address, type Hex } from "viem";
import type { Terms } from "./data";
import { ethInputError, parseEthInput } from "./ethText";

export interface Sale {
  everyone: boolean;
  /** Local date and time for a datetime-local field; empty means at once. */
  publicAt: string;
  price: string;
  badge: boolean;
  holders: boolean;
  earlyAt: string;
  earlyPrice: string;
  list: string;
  perAccount: string;
}
export const NEW_SALE: Sale = { everyone: true, publicAt: "", price: "0", badge: false, holders: false, earlyAt: "", earlyPrice: "0", list: "", perAccount: "1" };
/** Addresses per transaction when a list goes on chain. */
export const LIST_BATCH = 600;
export const MAX_LIST = 10_000;

const stamp = (local: string) => (local ? Math.floor(new Date(local).getTime() / 1000) : 1);
const local = (t: number) => {
  if (t <= Date.now() / 1000) return "";
  const d = new Date(t * 1000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

export const saleFrom = (t: Terms): Sale => ({
  everyone: !!t.publicStart, publicAt: local(t.publicStart), price: formatEther(t.publicPrice),
  badge: !!t.badgeStart, holders: !!t.passStart, earlyAt: local(t.passStart || t.badgeStart), earlyPrice: formatEther(t.earlyPrice), list: "", perAccount: String(t.perAccount),
});

export function termsOf(s: Sale, root: Hex = zeroHash, was?: Terms): Terms {
  const early = s.badge || s.holders;
  const publicPrice = parseEthInput(s.price) ?? 0n;
  // A door that is already open keeps its time.
  const at = (on: boolean, when: string, before = 0) => (!on ? 0 : when ? stamp(when) : before && before < Date.now() / 1000 ? before : 1);
  return {
    passRoot: root, passStart: at(s.holders, s.earlyAt, was?.passStart), badgeStart: at(s.badge, s.earlyAt, was?.badgeStart), publicStart: at(s.everyone, s.publicAt, was?.publicStart),
    perAccount: Number(s.perAccount), earlyPrice: early ? (parseEthInput(s.earlyPrice) ?? 0n) : publicPrice, publicPrice,
  };
}

export interface HolderList {
  addresses: Address[];
  /** Lines that are not addresses, as typed. */
  bad: string[];
  repeated: number;
}
/** Takes whatever a creator has: one address per line, commas, or a CSV exported from an explorer. */
export function parseList(text: string): HolderList {
  const seen = new Set<string>();
  const out: HolderList = { addresses: [], bad: [], repeated: 0 };
  for (const line of text.split(/\r?\n/)) {
    const cells = line.split(/[\s,;"']+/).filter(Boolean);
    const found = cells.filter((c) => isAddress(c, { strict: false }));
    if (!found.length && cells.length && /^0x/i.test(cells[0]!)) out.bad.push(line.trim().slice(0, 50));
    for (const f of found) {
      const a = f.toLowerCase() as Address;
      if (/^0x0+$/.test(a)) continue;
      if (seen.has(a)) out.repeated++;
      else { seen.add(a); out.addresses.push(a); }
    }
  }
  return out;
}

export function listProblems(l: HolderList): string[] {
  return [
    l.bad.length ? `Not an address: ${l.bad[0]}` : "",
    l.addresses.length > MAX_LIST ? `${l.addresses.length} addresses; the limit is ${MAX_LIST}` : "",
  ].filter(Boolean);
}

export function saleProblems(s: Sale, hasList = false): string[] {
  const early = s.badge || s.holders;
  const per = Number(s.perAccount);
  return [
    ethInputError(s.price, { allowZero: true }) && `Price: ${ethInputError(s.price, { allowZero: true })}`,
    early && ethInputError(s.earlyPrice, { allowZero: true }) && `Early price: ${ethInputError(s.earlyPrice, { allowZero: true })}`,
    !(Number.isInteger(per) && per >= 1 && per <= 10_000) && "The limit per person must be at least 1",
    !s.everyone && !early && "Nobody could mint: choose at least one group",
    s.holders && !hasList && !parseList(s.list).addresses.length && "Add the addresses of the people on your list",
    s.everyone && early && s.publicAt && s.earlyAt && stamp(s.publicAt) < stamp(s.earlyAt) && "The early group starts after everyone else",
  ].filter((x): x is string => !!x);
}
