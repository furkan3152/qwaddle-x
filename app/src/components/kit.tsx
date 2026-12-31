/** Small shared pieces: money, tokens, quantum marks, loading. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Address } from "viem";
import { artKey, draw, traitsOf, type Schema } from "../lib/art";
import { explain } from "../lib/chain";
import { explorerAddress } from "../lib/config";
import { schema as loadSchema, type Collection, type Holder, type Token } from "../lib/data";
import { ethFull, ethShort } from "../lib/ethText";
import { useApp } from "../state";
import { Icon } from "./Icon";
import { Tooltip } from "./Tooltip";

export const okb = (wei: bigint | null | undefined, digits = 4) => (wei === null || wei === undefined ? "—" : ethShort(wei, digits));
export const okbExact = (wei: bigint) => ethFull(wei);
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

export function useSchema(col?: Address): Schema | undefined {
  const [s, set] = useState<Schema>();
  useEffect(() => {
    let live = true;
    set(undefined);
    if (col) loadSchema(col).then((x) => live && set(x), () => {});
    return () => void (live = false);
  }, [col]);
  return s;
}

export function TokenImg({ col, token, className }: { col: Address; token?: Pick<Token, "id" | "seed">; className?: string }) {
  const s = useSchema(col);
  if (!s || !token) return <span className={`art sk ${className ?? ""}`} aria-hidden />;
  if (!token.seed) {
    return (
      <span className={`art x-egg ${className ?? ""}`} role="img" aria-label={`#${token.id}, still being drawn`}>
        <span>?</span>
      </span>
    );
  }
  return <img className={`art ${className ?? ""}`} src={draw(s, traitsOf(s, token.seed), artKey(col))} alt={`#${token.id}`} width={320} height={320} draggable={false} />;
}

/** A collection's face: its most common traits stacked. */
export function CollectionImg({ col, className }: { col: Address; className?: string }) {
  const s = useSchema(col);
  if (!s) return <span className={`art sk ${className ?? ""}`} aria-hidden />;
  const pick = s.categories.map((c) => c.traits.reduce((best, t, i) => (t.weight > c.traits[best]!.weight ? i : best), 0));
  return <img className={`art ${className ?? ""}`} src={draw(s, pick, artKey(col))} alt="" width={320} height={320} draggable={false} />;
}

export function CollectionAvatar({ col, size = 44 }: { col: Address; size?: number }) {
  return <span className="cavatar" style={{ ["--size" as string]: `${size}px` }}><CollectionImg col={col} /></span>;
}

/** Whether the NFT was ever in the hands of an ordinary key. */
export function HistoryMark({ unbroken, long }: { unbroken: boolean; long?: boolean }) {
  return (
    <Tooltip content={unbroken ? "Every account that held this NFT was quantum-safe when it arrived and when it left." : "This NFT was in an account that an ordinary key controls."}>
      <span className={`badge x-mark ${unbroken ? "ok" : "broken"}`}>
        <Icon name={unbroken ? "shield" : "alert"} size="sm" /> {unbroken ? "Unbroken" : "Broken"}{long && (unbroken ? " quantum history" : " quantum history")}
      </span>
    </Tooltip>
  );
}

const HOLDER: Record<Holder, { text: string; cls: string }> = {
  nest: { text: "Nest: opens only with an ML-DSA-65 key", cls: "ok" },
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
  return (
    <article className={`card ${index !== undefined ? "rise" : ""}`} style={index !== undefined ? { ["--i" as string]: Math.min(index, 12) } : undefined}>
      <a className="card-link" href={`#${itemLink(col.address, token.id)}`}>
        <div className="media">
          <TokenImg col={col.address} token={token} />
          {!token.unbroken && <div className="corner"><span className="badge x-mark broken">Broken</span></div>}
        </div>
        <div className="meta">
          <div className="nm"><span>#{token.id} <small className="faint">{col.name}</small></span></div>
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
