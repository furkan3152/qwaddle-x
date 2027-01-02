/** The code on a minter card: the same X name always gets the same one, so a post can be matched to its card. */
import { keccak256, toBytes } from "viem";

const LETTERS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export const cardSeed = (handle: string) => keccak256(toBytes(`qwaddle minter card ${handle.toLowerCase()}`));
export function cardCode(handle: string): string {
  let n = BigInt(cardSeed(handle)) >> 230n;
  let s = "";
  for (let i = 0; i < 5; i++, n >>= 5n) s += LETTERS[Number(n & 31n)];
  return `QW-${s}`;
}
