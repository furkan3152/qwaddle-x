import { useMemo } from "react";
import { ActivityTable } from "../components/Activity";
import { Button, ButtonLink } from "../components/Button";
import { Icon, type IconName } from "../components/Icon";
import { CollectionAvatar, CollectionImg, colLink, int, LoadError, NftCard, okb, useLoad } from "../components/kit";
import { MintBox } from "../components/MintBox";
import { Badge, EmptyState, Kicker, SectionHead, Skeleton, Stat, Ticker } from "../components/parts";
import { Qelvin } from "../components/Qelvin";
import { activity, collections, heist, listings, tokens, totals, type Collection, type Token } from "../lib/data";
import { door } from "../lib/passes";
import { useApp } from "../state";

async function load() {
  const [cols, live, acts, sums, h] = await Promise.all([collections(), listings(60), activity(0, 8), totals(), heist()]);
  const fresh = await Promise.all(
    live.slice(0, 6).map(async (l) => {
      const col = cols.find((c) => c.address.toLowerCase() === l.collection.toLowerCase());
      const [token] = col ? await tokens(col, l.tokenId, l.tokenId) : [];
      return col && token ? { l, col, token } : null;
    }),
  );
  const floors = new Map<string, bigint>();
  for (const l of live) {
    const k = l.collection.toLowerCase();
    if (!floors.has(k) || l.price < floors.get(k)!) floors.set(k, l.price);
  }
  return { cols, acts, sums, h, floors, fresh: fresh.filter((f): f is { l: (typeof live)[0]; col: Collection; token: Token } => !!f) };
}

function Hero({ col }: { col?: Collection }) {
  const state = col && door(col);
  const badge = !col ? null : col.totalMinted >= col.maxSupply ? <Badge>Sold out</Badge> : state === "public" ? <Badge tone="live">Minting now</Badge> : state === "early" ? <Badge tone="live">Early doors open</Badge> : <Badge tone="soon">Soon</Badge>;
  return (
    <article className="hm-hero px-frame rise x-hero" aria-labelledby="hero">
      <div className="hm-hero-bg hero-in" aria-hidden />
      <div className="aurora hm-hero-aurora" aria-hidden />
      <div className="hm-hero-shade" aria-hidden />
      <div className="hm-hero-status">{badge}</div>
      <div className="hm-hero-content">
        <Kicker tone="gold">On X Layer</Kicker>
        <h1 id="hero" className="t-brand-xl hm-hero-title x-title">NFTs your wallet key can't lose</h1>
        <p className="hm-hero-desc x-desc">
          Someone who steals an ordinary wallet key takes everything in it. A Qwaddle NFT lives in a Nest, which opens only with a
          quantum-safe signature that X Layer itself checks.
        </p>
        {col ? <MintBox col={col} className="hm-mintbox" /> : (
          <div className="hm-mintbox panel"><Skeleton w="60%" h={26} /><Skeleton h={8} style={{ margin: "18px 0" }} /><Skeleton h={48} radius={0} /></div>
        )}
      </div>
    </article>
  );
}

const STEPS: { icon: IconName; title: string; text: string }[] = [
  { icon: "key", title: "Make a key", text: "A fingerprint or a password makes an ML-DSA-65 key on your device. No seed phrase." },
  { icon: "shield", title: "Mint into your Nest", text: "The contract accepts the mint only after X Layer has checked your signature." },
  { icon: "tag", title: "Trade safely", text: "Listing, selling and sending all need that key. Buyers can pay from any wallet." },
];

export function Home() {
  const { deploymentError } = useApp();
  const { data, error, retry } = useLoad(load, [], 20_000);
  const byAddress = useMemo(() => new Map(data?.cols.map((c) => [c.address.toLowerCase(), c])), [data]);
  const genesis = data?.cols.find((c) => c.isGenesis) ?? data?.cols[0];
  if (deploymentError) return <div className="page"><EmptyState as="h1" title="Not open here yet" pose="sleep">{deploymentError}</EmptyState></div>;
  return (
    <div className="page home">
      {error && !data && <LoadError error={error} retry={retry} />}
      <div className="hm-top x-top">
        <Hero col={genesis} />
        <aside className="x-side">
          <a className="panel x-heist-card" href="#/heist">
            <Kicker tone="gold">The heist</Kicker>
            <h2 className="h-md">This wallet's private key is public</h2>
            <div className="x-heist-row">
              <Qelvin pose="shield" size={120} />
              <div>
                <div className="x-big num">{data?.h ? <Ticker value={data.h.attempts} /> : "…"}</div>
                <div className="muted small">attempts to steal its penguin</div>
                <div className="x-big num ok">{data?.h?.winner ? "1" : "0"}</div>
                <div className="muted small">worked</div>
              </div>
            </div>
            <span className="btn secondary sm">Try to steal it <Icon name="arrow" /></span>
          </a>
          <div className="panel x-totals" aria-label="Totals, read from X Layer">
            <Stat label="Nests opened" value={data ? <Ticker value={data.sums.nests} /> : "…"} size="sm" />
            <Stat label="NFTs minted" value={data ? <Ticker value={data.sums.mints} /> : "…"} size="sm" />
            <Stat label="Sales" value={data ? <Ticker value={data.sums.sales} /> : "…"} size="sm" />
            <Stat label="Volume" value={data ? okb(data.sums.volume) : "…"} unit="OKB" size="sm" />
          </div>
        </aside>
      </div>

      <section className="section hm-band px-frame x-band" aria-labelledby="how">
        <div className="hm-band-intro">
          <div className="hm-band-guard"><Qelvin pose="shield" size={120} /></div>
          <div className="stack">
            <Kicker tone="aurora">How it works</Kicker>
            <h2 id="how" className="h-md">Your wallet pays. It never decides</h2>
            <p>An ordinary wallet can pay the gas or the price. It never gets a say in what your Nest does.</p>
            <div><ButtonLink to="/check" size="sm" iconRight="arrow">Check it yourself</ButtonLink></div>
          </div>
        </div>
        <ol className="hm-band-steps">
          {STEPS.map((s, i) => (
            <li key={s.title} className="px-frame"><span className="n px-frame" aria-hidden>{i + 1}</span><div><b><Icon name={s.icon} size="sm" /> {s.title}</b><p>{s.text}</p></div></li>
          ))}
        </ol>
      </section>

      <section className="section" aria-labelledby="cols">
        <SectionHead id="cols" kicker={<Kicker>Launchpad</Kicker>} title="Collections" actions={<ButtonLink to="/create" size="sm" icon="sparkle">Launch yours</ButtonLink>} />
        <div className="x-cols">
          {data?.cols.map((c) => (
            <a key={c.address} className="hm-dcard px-frame" href={`#${colLink(c.address)}`}>
              <div className="hm-dcard-cov x-cov"><CollectionImg col={c.address} /></div>
              <div className="hm-dcard-bd">
                <div className="row"><CollectionAvatar col={c.address} size={40} /><b className="hm-dcard-nm">{c.name}</b></div>
                <div className="hm-dcard-ft">
                  <span>Minted <b className="num">{int(c.totalMinted)} / {int(c.maxSupply)}</b></span>
                  <span className="r">Floor <b className="num">{data.floors.has(c.address.toLowerCase()) ? `${okb(data.floors.get(c.address.toLowerCase())!)} OKB` : "—"}</b></span>
                </div>
              </div>
            </a>
          )) ?? Array.from({ length: 3 }, (_, i) => <Skeleton key={i} h={220} />)}
          {data && data.cols.length < 3 && (
            <a className="hm-dcard px-frame x-yours" href="#/create"><Qelvin pose="think" size={80} /><b>Your community's collection</b><span className="muted small">Upload pixel layers, let your token's holders in first, earn from every sale.</span></a>
          )}
        </div>
      </section>

      {!!data?.fresh.length && (
        <section className="section" aria-labelledby="fresh">
          <SectionHead id="fresh" kicker={<Kicker>Marketplace</Kicker>} title="Freshly listed" />
          <div className="grid-cards cols-6">{data.fresh.map((f, i) => <NftCard key={String(f.l.id)} col={f.col} token={f.token} price={f.l.price} index={i} />)}</div>
        </section>
      )}

      <section className="section" aria-labelledby="acts">
        <SectionHead id="acts" kicker={<Kicker>Live</Kicker>} title="Latest activity" />
        <div className="panel act-table">
          {data?.acts.length ? <ActivityTable rows={data.acts} cols={byAddress} /> : data ? <EmptyState compact title="Nothing yet" action={<Button size="sm" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>Mint the first one</Button>} /> : <Skeleton h={160} />}
        </div>
      </section>
    </div>
  );
}
