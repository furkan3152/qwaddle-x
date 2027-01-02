/**
 * The Genesis mint asks for one thing: a post on X that quotes ours and shows a minter card.
 * X's public embed service, which needs no account or key, says who wrote a post and what it says.
 * That a visitor follows us cannot be asked of anybody, so we do not claim to check it.
 */
import { cardCode } from "@qwaddle/nest/card";
import { keccak256, toHex } from "viem";

export interface Post { handle: string; id: string }

export function parsePost(url: string): Post | null {
  const m = /^https:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/(\w{1,15})\/status\/(\d{5,25})(?:[/?#].*)?$/.exec(url.trim());
  return m ? { handle: m[1]!, id: m[2]! } : null;
}

/** Throws a sentence for the visitor when this is not such a post. Returns its author as X names them. */
export async function checkPost(url: string, ask: typeof fetch = fetch): Promise<Post> {
  const post = parsePost(url);
  if (!post) throw new Error("That is not a link to a post. Open your post on X and copy its link.");
  const r = await ask(`https://publish.twitter.com/oembed?omit_script=1&dnt=1&url=${encodeURIComponent(`https://twitter.com/${post.handle}/status/${post.id}`)}`, { signal: AbortSignal.timeout(8_000) })
    .catch(() => null);
  if (!r || r.status === 429 || r.status >= 500) throw new Error("X is not answering right now. Try again in a minute.");
  if (!r.ok) throw new Error("X does not show this post. Is it deleted, or is the account private?");
  const { author_url, html } = (await r.json()) as { author_url?: string; html?: string };
  const handle = /^https:\/\/(?:x|twitter)\.com\/(\w{1,15})$/.exec(author_url ?? "")?.[1];
  if (!handle) throw new Error("X does not show this post. Is it deleted, or is the account private?");
  if (!html?.toUpperCase().includes(cardCode(handle))) throw new Error(`This post does not carry the code of @${handle}'s card, ${cardCode(handle)}.`);
  return { handle: handle.toLowerCase(), id: post.id };
}

/** A pass is a name and our mark on it. Only this server can make one. */
const mark = (secret: string, who: string) => keccak256(toHex(`pass ${secret} ${who}`)).slice(2, 34);
export const makePass = (secret: string, who: string) => `${who}.${mark(secret, who)}`;
export function readPass(secret: string, pass: unknown): string | null {
  const [who, m] = typeof pass === "string" ? pass.split(".") : [];
  return who && m === mark(secret, who) ? who : null;
}
