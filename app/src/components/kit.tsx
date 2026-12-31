/** Small shared pieces: money, tokens, quantum marks, loading. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Address } from "viem";
import { explain } from "../lib/chain";
import { explorerAddress } from "../lib/config";
import { book, cover, picture, tokenName, type Book } from "../lib/books";
import type { Collection, Holder, Token } from "../lib/data";
import { okbExact } from "../lib/money";
import { useApp } from "../state";
import { Icon } from "./Icon";
import { Tooltip } from "./Tooltip";

export { okb, okbExact } from "../lib/money";
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const int = (n: number | bigint) => Number(n).toLocaleString("en-US");
export const colLink = (a: Address) => `/c/${a}`;
export const itemLink = (a: Address, id: number) => `/c/${a}/${id}`;

export function ago(time: number) {
  const s = Math.max(0, Date.now() / 1000 - time);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

/** Loads on mount, when `deps` change, after every confirmed action, and every `poll` ms while visible. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[], poll = 0) {
  const { version } = useApp();
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => setData(undefined), deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let live = true;
    let timer = 0;
    const load = () =>
      latest.current().then(
        (d) => { if (live) { setData(d); setError(null); } },
        (e) => live && setError(explain(e)),
      ).finally(() => {
        if (live && poll) timer = window.setTimeout(() => (document.hidden ? (timer = window.setTimeout(load, poll)) : load()), poll);
      });
    void load();
    return () => { live = false; window.clearTimeout(timer); };
  }, [...deps, version, n, poll]); // eslint-disable-line react-hooks/exhaustive-deps
  const retry = useCallback(() => setN((x) => x + 1), []);
  return { data, error, retry };
}

/** A value that is loaded once and kept while `key` stays the same. Undefined while loading, null if it failed. */
function useOnce<T>(load: (() => Promise<T>) | null, key: string): T | null | undefined {
  const [v, set] = useState<{ key: string; value: T | null }>();
  useEffect(() => {
    if (!load) return;
    let live = true;
    load().then((value) => live && set({ key, value }), () => live && set({ key, value: null }));
    return () => void (live = false);
  }, [key, !load]); // eslint-disable-line react-hooks/exhaustive-deps
  return v?.key === key ? v.value : undefined;
}
export const useBook = (col?: Address): Book | null | undefined => useOnce(col ? () => book(col) : null, col ?? "");

function Picture({ url, alt, className }: { url: string | null | undefined; alt: string; className?: string }) {
  if (url === undefined) return <span className={`art sk ${className ?? ""}`} aria-hidden />;
  if (!url) return <span className={`art x-lost ${className ?? ""}`} role="img" aria-label={`${alt}: the picture did not load`}><Icon name="layers" /></span>;
  // Small pictures are pixel art and stay crisp; larger ones are photographs or drawings.
  return <img className={`art ${className ?? ""}`} src={url} alt={alt} draggable={false} loading="lazy" decoding="async"
    onLoad={(e) => e.currentTarget.classList.toggle("smooth", e.currentTarget.naturalWidth > 128)} />;
}

export function TokenImg({ col, token, className }: { col: Address; token?: Pick<Token, "id" | "seed" | "slot">; className?: string }) {
  const url = useOnce(token?.seed ? () => picture(col, token) : null, `${col}/${token?.id}/${token?.seed}`);
  if (token && !token.seed) {
    return (
      <span className={`art x-egg ${className ?? ""}`} role="img" aria-label={`#${token.id}, still being drawn`}>
        <span>?</span>
      </span>
    );
  }
  return <Picture url={url} alt={token ? `#${token.id}` : ""} className={className} />;
}

/** A collection's face. */
export function CollectionImg({ col, className }: { col: Address; className?: string }) {
  return <Picture url={useOnce(() => cover(col), col)} alt="" className={className} />;
}

export function CollectionAvatar({ col, size = 44 }: { col: Address; size?: number }) {
  return <span className="cavatar" style={{ ["--size" as string]: `${size}px` }}><CollectionImg col={col} /></span>;
}

/** Whether the NFT was ever in the hands of an ordinary key. */
export function HistoryMark({ unbroken, long }: { unbroken: boolean; long?: boolean }) {
  return (
    <Tooltip content={unbroken ? "Every account that held this NFT was quantum-safe when it arrived and when it left." : "This NFT was in an account that an ordinary key controls."}>
      <span className={`badge x-mark ${unbroken ? "ok" : "broken"}`}>
        <Icon name={unbroken ? "shield" : "alert"} size="sm" /> {unbroken ? "Unbroken" : "Broken"}{long && " quantum history"}
      </span>
    </Tooltip>
  );
}

const HOLDER: Record<Holder, { text: string; cls: string }> = {
  nest: { text: "Nest: only a quantum-safe key opens it", cls: "ok" },
  official: { text: "Official X Layer post-quantum account", cls: "ok" },
  upgraded: { text: "Upgraded wallet: its old key is switched off", cls: "ok" },
  ordinary: { text: "Ordinary wallet: an old-style key can move it", cls: "broken" },
};
export function HolderMark({ kind }: { kind?: Holder }) {
  if (!kind) return null;
  return <span className={`x-holder ${HOLDER[kind].cls}`}><Icon name={kind === "ordinary" ? "alert" : "shield"} size="sm" /> {HOLDER[kind].text}</span>;
}

export function Addr({ a, mine }: { a: Address; mine?: boolean }) {
  const link = explorerAddress(a);
  const body = <span className="mono">{mine ? "You" : short(a)}</span>;
  return link ? <a className="x-addr" href={link} target="_blank" rel="noreferrer noopener" title={a}>{body}</a> : <span title={a}>{body}</span>;
}

export function NftCard({ col, token, price, action, index }: { col: Pick<Collection, "address" | "name">; token: Token; price?: bigint | null; action?: ReactNode; index?: number }) {
  const own = tokenName(col.name, token.id, useBook(col.address) ?? undefined, token);
  return (
    <article className={`card ${index !== undefined ? "rise" : ""}`} style={index !== undefined ? { ["--i" as string]: Math.min(index, 12) } : undefined}>
      <a className="card-link" href={`#${itemLink(col.address, token.id)}`}>
        <div className="media">
          <TokenImg col={col.address} token={token} />
          {!token.unbroken && <div className="corner"><span className="badge x-mark broken">Broken</span></div>}
        </div>
        <div className="meta">
          <div className="nm"><span>{own === `${col.name} #${token.id}` ? <>#{token.id} <small className="faint">{col.name}</small></> : own}</span></div>
          {price === undefined ? null : price === null ? <div className="pr na">Not listed</div> : <div className="pr">{okbExact(price)}<small>OKB</small></div>}
        </div>
      </a>
      {action && <div className="qb">{action}</div>}
    </article>
  );
}

export function LoadError({ error, retry }: { error: string; retry: () => void }) {
  return (
    <div className="callout danger" role="alert">
      <Icon name="alert" />
      <div>{error} <button type="button" className="btn ghost sm" onClick={retry}>Try again</button></div>
    </div>
  );
}
