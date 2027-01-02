import { useMemo, useState } from "react";
import { ActivityTable } from "../components/Activity";
import { Button, ButtonLink } from "../components/Button";
import { Icon, type IconName } from "../components/Icon";
import { colLink, int, itemLink, LoadError, NftCard, okb, TokenImg, useLoad } from "../components/kit";
import { BuyDialog, type Wanted } from "../components/Buy";
import { MintBox } from "../components/MintBox";
import { Badge, EmptyState, Kicker, SectionHead, Skeleton, Stat, Ticker } from "../components/parts";
import { Qelvin } from "../components/Qelvin";
import { CHAIN_NAME } from "../lib/config";
import { collections, heist, listings, same, tokens, totals, type Collection } from "../lib/data";
import { DropCard, minting, Trending } from "../components/Shelves";
import { SearchBox } from "../components/Search";
import { market } from "../lib/market";
import { door } from "../lib/passes";
import { useApp } from "../state";

/** The newest six for sale, with what their cards need. */
async function fresh(cols: Collection[]) {
  const live = (await listings(60)).filter((l) => cols.some((c) => same(c.address, l.collection))).slice(0, 6);
  return Promise.all(live.map(async (listing) => {
    const col = cols.find((c) => same(c.address, listing.collection))!;
    const [token] = await tokens(col, listing.tokenId, listing.tokenId);
    return { listing, col, token: token! };
  }));
}

/** The Genesis drop: what it is, the mint itself, and who just got one. */
function Hero({ col }: { col?: Collection }) {
  const state = col && door(col);
  const out = !!col && col.totalMinted >= col.maxSupply;
  const badge = !col ? null : out ? <Badge>Sold out</Badge> : state === "public" ? <Badge tone="live">Minting now</Badge> : state === "early" ? <Badge tone="live">Early doors open</Badge> : <Badge tone="soon">Soon</Badge>;
  const { data: newest } = useLoad(async () => (col?.totalMinted ? (await tokens(col, Math.max(1, col.totalMinted - 4), col.totalMinted)).reverse() : []), [col?.address, col?.totalMinted], 20_000);
  return (
    <article className="hm-hero px-frame rise x-hero" aria-labelledby="hero">
      <div className="hm-hero-bg hero-in" aria-hidden />
      <div className="aurora hm-hero-aurora" aria-hidden />
      <div className="hm-hero-shade" aria-hidden />
      <div className="hm-hero-status">{badge}</div>
      <div className="hm-hero-content">
        <Kicker tone="gold">Genesis mint on {CHAIN_NAME}</Kicker>
        <h1 id="hero" className="t-brand-xl hm-hero-title x-title">{col ? <a href={`#${colLink(col.address)}`}>Qwaddle Genesis</a> : "Qwaddle Genesis"}</h1>
        <p className="hm-hero-desc x-desc">
          <b>{int(col?.maxSupply ?? 1111)} penguins a stolen wallet key can't move.</b> Each one is drawn on X Layer itself and lives in a Nest,
          an account that opens only with a quantum-safe key made on your device.
        </p>
        {col ? <MintBox col={col} className="hm-mintbox" /> : (
          <div className="hm-mintbox panel"><Skeleton w="60%" h={26} /><Skeleton h={8} style={{ margin: "18px 0" }} /><Skeleton h={48} radius={0} /></div>
        )}
      </div>
      {col && !!newest?.length && (
        <div className="x-hatched">
          <span>Just minted</span>
          <ul>{newest.map((t) => <li key={t.id}><a href={`#${itemLink(col.address, t.id)}`} aria-label={`${col.name} #${t.id}`}><TokenImg col={col.address} token={t} /><b className="num">#{t.id}</b></a></li>)}</ul>
        </div>
      )}
    </article>
  );
}

const STEPS: { icon: IconName; title: string; text: string }[] = [
  { icon: "key", title: "Make a key", text: "A fingerprint or a password makes a quantum-safe key (ML-DSA-65) on your device. No seed phrase." },
  { icon: "shield", title: "Mint into your Nest", text: "X Layer itself checks your signature, and only then the NFT exists." },
  { icon: "tag", title: "Trade safely", text: "Listing, selling and sending all need that key. Buyers can pay from any wallet." },
];

export function Home() {
  const { deploymentError, saved } = useApp();
  // Each part loads and fails on its own, so a slow answer never holds back the mint box.
  const { data: cols, error, retry } = useLoad(() => collections(), [], 20_000);
  const { data: h } = useLoad(heist, [], 20_000);
  const { data: thief } = useLoad(async () => (h ? (await tokens({ address: h.collection, totalMinted: h.tokenId }, h.tokenId, h.tokenId))[0] : undefined), [h?.tokenId]);
  const { data: sums } = useLoad(totals, [], 20_000);
  const { data: figures } = useLoad(async () => (cols ? market(cols) : undefined), [cols?.length], 30_000);
  const { data: sale } = useLoad(async () => (cols ? fresh(cols) : undefined), [cols?.length], 20_000);
  const [wanted, setWanted] = useState<Wanted | null>(null);
  const acts = figures?.acts.slice(0, 8);
  const byAddress = useMemo(() => new Map(cols?.map((c) => [c.address.toLowerCase(), c])), [cols]);
  // Only our own collection may stand here: this is where visitors press Mint first.
  const genesis = cols?.find((c) => c.isGenesis);
  if (deploymentError) return <div className="page"><EmptyState as="h1" title="Not open here yet" pose="sleep">{deploymentError}</EmptyState></div>;
  return (
    <div className="page home">
      <SearchBox className="home-search" />
      {error && !cols && <LoadError error={error} retry={retry} />}
      <div className="hm-top x-top">
        <Hero col={genesis} />
        <aside className="x-side">
          <a className="panel x-heist-card" href="#/heist">
            <Kicker tone="gold">The heist</Kicker>
            <h2 className="h-md">One stolen key, two penguins</h2>
            <div className="x-pair">
              <figure className="bad"><span className="x-pic">{h && <TokenImg col={h.collection} token={thief} />}</span><figcaption>Ordinary wallet<b>{h?.twin ? <>Stolen <Ticker value={h.twin.taken} />×</> : "Stolen"}</b></figcaption></figure>
              <figure className="good"><span className="x-pic">{h && <TokenImg col={h.collection} token={thief} />}</span><figcaption>Nest<b>{h?.winner ? "Stolen" : "Still there"}</b></figcaption></figure>
            </div>
            <span className="btn secondary">Use the key yourself <Icon name="arrow" /></span>
          </a>
          <div className="panel x-totals" aria-label="Totals, read from X Layer">
            <Stat label="Nests opened" value={sums ? <Ticker value={sums.nests} /> : "…"} size="sm" />
            <Stat label="NFTs minted" value={sums ? <Ticker value={sums.mints} /> : "…"} size="sm" />
            <Stat label="Sales" value={sums ? <Ticker value={sums.sales} /> : "…"} size="sm" />
            <Stat label="Volume" value={sums ? okb(sums.volume) : "…"} unit="OKB" size="sm" />
            <a className="link small x-more-stats" href="#/stats">The same without our own tests</a>
          </div>
        </aside>
      </div>

      <Trending figures={figures} />

      <section className="section" aria-labelledby="cols">
        <SectionHead id="cols" kicker={<Kicker>Launchpad</Kicker>} title="Minting now" actions={<><ButtonLink to="/create" size="sm" icon="plus">Launch yours</ButtonLink><ButtonLink to="/drops" size="sm" iconRight="arrow">See all</ButtonLink></>} />
        <div className="x-cols">
          {cols?.filter(minting).slice(0, 8).map((c) => <DropCard key={c.address} col={c} />) ?? Array.from({ length: 3 }, (_, i) => <Skeleton key={i} h={220} />)}
          {cols && cols.length < 3 && (
            <a className="hm-dcard px-frame x-yours" href="#/create"><Qelvin pose="think" size={80} /><b>Your community's collection</b><span className="muted small">Drop your images, let your token's holders in first, earn from every sale.</span></a>
          )}
        </div>
      </section>

      {!!sale?.length && (
        <section className="section" aria-labelledby="fresh">
          <SectionHead id="fresh" kicker={<Kicker>Marketplace</Kicker>} title="Freshly listed" />
          <div className="grid-cards cols-6">
            {sale.map(({ listing, col, token }, i) => (
              <NftCard key={String(listing.id)} col={col} token={token} price={listing.price} index={i}
                action={same(listing.seller, saved?.nest) ? undefined : <button type="button" onClick={() => setWanted({ col, token, listing, name: `${col.name} #${token.id}` })}>Buy now</button>} />
            ))}
          </div>
        </section>
      )}
      <BuyDialog wanted={wanted} close={() => setWanted(null)} />

      <section className="section hm-band px-frame x-band" aria-labelledby="how">
        <div className="hm-band-intro">
          <div className="hm-band-guard"><Qelvin pose="shield" size={120} /></div>
          <div className="stack">
            <Kicker tone="aurora">How it works</Kicker>
            <h2 id="how" className="h-md">Your wallet pays. It never decides</h2>
            <p>An ordinary wallet can pay the gas or the price. It never gets a say in what your Nest does.</p>
            <div><ButtonLink to="/check" size="sm" iconRight="arrow">Has my wallet shown its key?</ButtonLink></div>
          </div>
        </div>
        <ol className="hm-band-steps">
          {STEPS.map((s, i) => (
            <li key={s.title} className="px-frame"><span className="n px-frame" aria-hidden>{i + 1}</span><div><b><Icon name={s.icon} size="sm" /> {s.title}</b><p>{s.text}</p></div></li>
          ))}
        </ol>
      </section>

      <section className="section" aria-labelledby="acts">
        <SectionHead id="acts" kicker={<Kicker>Live</Kicker>} title="Latest activity" actions={<ButtonLink to="/activity" size="sm" iconRight="arrow">See all</ButtonLink>} />
        <div className="panel act-table">
          {acts?.length ? <ActivityTable rows={acts} cols={byAddress} /> : acts ? <EmptyState compact title="Nothing yet" action={<Button size="sm" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>Mint the first one</Button>} /> : <Skeleton h={160} />}
        </div>
      </section>
    </div>
  );
}
