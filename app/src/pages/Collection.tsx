import { useEffect, useMemo, useState } from "react";
import type { Address } from "viem";
import { ActivityTable } from "../components/Activity";
import { Button, ButtonLink } from "../components/Button";
import { BuyDialog, type Wanted } from "../components/Buy";
import { Chosen, chosen, Filters, NO_FILTER, type Counts, type Filter } from "../components/Filters";
import { Input, Select } from "../components/Form";
import { Addr, colLink, CollectionImg, HolderMark, int, itemLink, LoadError, NftCard, okb, TokenImg, useBook, useLoad } from "../components/kit";
import { Manage } from "../components/Manage";
import { MintBox } from "../components/MintBox";
import { Sheet } from "../components/Overlay";
import { Badge, CopyAddress, EmptyState, Seg, Skeleton, Stat, Tabs } from "../components/parts";
import { CopyLink, ShareOnX } from "../components/Share";
import { tokenName, tokenTraits } from "../lib/books";
import { collection, holderKind, listingsIn, same, tokens, type Collection, type Token } from "../lib/data";
import { floorOf, lastSales, ranks, recentActivity } from "../lib/market";
import { door } from "../lib/passes";
import { linkError } from "../lib/studio";
import { go } from "../router";
import { useApp } from "../state";

const PAGE = 40;
type Sort = "price" | "dear" | "rare" | "id" | "new";
const SORTS: { value: Sort; label: string }[] = [
  { value: "price", label: "Price: low to high" }, { value: "dear", label: "Price: high to low" }, { value: "rare", label: "Rarest first" }, { value: "id", label: "Token number" }, { value: "new", label: "Newest first" },
];

export function CollectionPage({ address }: { address: Address }) {
  const { saved } = useApp();
  const { data, error, retry } = useLoad(async () => {
    const col = await collection(address);
    if (!col) return { col: null };
    const [all, live, acts, creator] = await Promise.all([tokens(col), listingsIn(col), recentActivity(), holderKind(col.creator)]);
    return { col, all, live, acts: acts.filter((a) => same(a.collection, address)), creator };
  }, [address], 30_000);
  const col = data?.col;
  if (data && !col) {
    return <div className="page"><EmptyState as="h1" title="Not a Qwaddle collection" pose="think" action={<ButtonLink to="/" variant="primary">Back to Discover</ButtonLink>}>This address was not made by Qwaddle, so we show nothing from it and offer no buttons.</EmptyState></div>;
  }
  if (col && !col.isSealed) {
    return (
      <div className="page">
        <EmptyState as="h1" title={`${col.name} is still being set up`} pose="think" action={same(col.creator, saved?.nest) ? <ButtonLink to="/create" variant="primary">Continue the upload</ButtonLink> : <ButtonLink to="/" variant="primary">Back to Discover</ButtonLink>}>
          Its art is not complete on X Layer yet, so nobody can mint.
        </EmptyState>
      </div>
    );
  }
  const all = data?.all;
  const owners = all ? new Set(all.map((t) => t.owner.toLowerCase())).size : 0;
  const unbroken = all?.filter((t) => t.history === "unbroken").length ?? 0;
  const floor = data?.live ? floorOf(data.live) : null;
  const volume = data?.acts?.reduce((s, a) => (a.kind === "sale" ? s + a.price : s), 0n) ?? 0n;
  const mine = same(col?.creator, saved?.nest);
  const minting = !!col && col.totalMinted < col.maxSupply;
  const state = col && door(col);
  const share = (part: number, of: number) => (of ? `${Math.floor((part / of) * 100)}%` : "—");
  return (
    <div className="cp">
      <Banner col={col} all={all} />
      <div className="page">
        {error && <LoadError error={error} retry={retry} />}
        <header className={`cp-head ${minting ? "with-mint" : ""}`}>
          <div className="cp-left">
            <div className="cp-ident">
              <div className={`cp-avatar px-frame ${col?.isGenesis ? "is-official" : ""}`}>{col ? <CollectionImg col={address} /> : <Skeleton h="100%" />}</div>
              <div className="cp-nameline">
                <h1 className="h-lg">{col?.name ?? <Skeleton w={260} h={34} />}</h1>
                {col?.isGenesis && <Badge tone="gold">By Qwaddle</Badge>}
                {col && (!minting ? <Badge>Sold out</Badge> : state === "public" || state === "early" ? <Badge tone="live">Minting now</Badge> : <Badge tone="soon">Soon</Badge>)}
              </div>
              {col && (
                <div className="cp-meta">
                  <span>By <Addr a={col.creator} mine={mine} /></span><span className="dot">·</span><HolderMark kind={data?.creator} /><span className="dot">·</span><CopyAddress address={address} label="Copy the contract's address" />
                  {col.link && !linkError(col.link) && <><span className="dot">·</span><a className="link" href={col.link} target="_blank" rel="noreferrer noopener nofollow">{new URL(col.link).hostname.replace(/^www\./, "")}</a></>}
                </div>
              )}
              {col && <p className="cp-desc">{col.description}</p>}
              {col && !mine && <div className="row"><ShareOnX text={`${col.name} on X Layer: NFTs that a stolen wallet key can't move.`} path={colLink(address)} /><CopyLink path={colLink(address)} /></div>}
            </div>
            <div className="cp-stats">
              <Stat label="Floor price" value={floor === null ? "—" : okb(floor)} unit={floor === null ? undefined : "OKB"} />
              <Stat label="Volume" value={data ? okb(volume) : "…"} unit="OKB" />
              <Stat label="Listed" value={data?.live && all ? share(data.live.length, all.length) : "…"} unit={data?.live ? int(data.live.length) : undefined} />
              <Stat label="Owners" value={all ? int(owners) : "…"} unit={all?.length ? share(owners, all.length) : undefined} />
              <Stat label="Unbroken history" value={all ? share(unbroken, all.length) : "…"} />
              <Stat label="Creator earnings" value={col ? `${col.royaltyBps / 100}%` : "…"} />
            </div>
          </div>
          {col && minting && <MintBox col={col} className="cp-mint x-col-mint" />}
        </header>
        {col && mine && (
          <div className="x-own-col">
            <div className="panel x-live" role="status">
              <b>{col.name} is live. Send people this link.</b>
              <CopyLink path={colLink(address)} />
              <ShareOnX text={`${col.name} is minting on X Layer. No wallet needed, and a stolen key can't move it.`} path={colLink(address)} />
            </div>
            <Manage col={col} onDone={retry} />
          </div>
        )}
        {col && all && data.live && data.acts ? <Shelf col={col} all={all} live={data.live} acts={data.acts} /> : !error && <div className="grid-cards x-first">{Array.from({ length: 10 }, (_, i) => <Skeleton key={i} h={280} />)}</div>}
      </div>
    </div>
  );
}

/** Our own collection has a painted banner. Every other one gets a line-up of what was minted. */
function Banner({ col, all }: { col?: Collection | null; all?: Token[] }) {
  const book = useBook(col?.address);
  const minted = all?.filter((t) => t.seed).slice(0, 7) ?? [];
  // Finished images can stand here before anybody minted them.
  const pieces = book?.kind === "gallery" ? book.pieces.slice(0, 7).map((p, i) => ({ id: -i, seed: "0x01" as const, slot: p.upTo })) : [];
  const show = minted.length < pieces.length ? pieces : minted;
  return (
    <div className="cp-banner" aria-hidden>
      {col?.isGenesis ? <div className="cp-banner-art hero-in" style={{ backgroundImage: "url(/ui/genesis-banner.png)" }} /> : (
        <div className="cp-scene">
          <div className="aurora" />
          {col && <ul className="cp-lineup hero-in">{show.length ? show.map((t) => <li key={t.id} className="px-frame"><TokenImg col={col.address} token={t} /></li>) : <li className="px-frame"><CollectionImg col={col.address} /></li>}</ul>}
          <div className="cp-shelf" />
        </div>
      )}
      <div className="cp-banner-shade" />
    </div>
  );
}

function Shelf({ col, all, live, acts }: { col: Collection; all: Token[]; live: Awaited<ReturnType<typeof listingsIn>>; acts: Awaited<ReturnType<typeof recentActivity>> }) {
  const { saved } = useApp();
  const address = col.address;
  const book = useBook(address);
  const [tab, setTab] = useState<"items" | "activity">("items");
  const [filter, setFilter] = useState<Filter>(NO_FILTER);
  const [side, setSide] = useState(true);
  const [sheet, setSheet] = useState(false);
  const [text, setText] = useState("");
  const [sort, setSort] = useState<Sort>("price");
  const [view, setView] = useState<"grid" | "dense">("grid");
  const [kind, setKind] = useState<"all" | "sale" | "list" | "mint" | "transfer">("all");
  const [n, setN] = useState(PAGE);
  const [wanted, setWanted] = useState<Wanted | null>(null);
  useEffect(() => setN(PAGE), [filter, text, sort]);

  const offer = useMemo(() => new Map(live.map((l) => [l.tokenId, l])), [live]);
  const rank = useMemo(() => (book ? ranks(book, all) : new Map<number, number>()), [book, all]);
  const sold = useMemo(() => lastSales(acts), [acts]);
  const traits = useMemo(() => new Map(book ? all.map((t) => [t.id, new Map(tokenTraits(book, t).map((x) => [x.name, x.value]))]) : []), [book, all]);
  const counts = useMemo<Counts>(() => {
    const c: Counts = { total: all.length, history: new Map(), traits: new Map() };
    for (const t of all) c.history.set(t.history, (c.history.get(t.history) ?? 0) + 1);
    for (const own of traits.values()) for (const [name, value] of own) {
      if (!c.traits.has(name)) c.traits.set(name, new Map());
      c.traits.get(name)!.set(value, (c.traits.get(name)!.get(value) ?? 0) + 1);
    }
    return c;
  }, [all, traits]);
  const shown = useMemo(() => {
    const word = text.trim().toLowerCase().replace(/^#/, "");
    const fits = (t: Token) => {
      const price = offer.get(t.id)?.price;
      if (filter.status === "listed" && price === undefined) return false;
      if (filter.status === "mine" && !same(t.owner, saved?.nest)) return false;
      if ((filter.min !== null || filter.max !== null) && (price === undefined || price < (filter.min ?? 0n) || (filter.max !== null && price > filter.max))) return false;
      if (filter.history.size && !filter.history.has(t.history)) return false;
      if (word && !(/^\d+$/.test(word) ? String(t.id) === word : tokenName(col.name, t.id, book ?? undefined, t).toLowerCase().includes(word))) return false;
      return [...filter.traits].every(([cat, want]) => want.has(traits.get(t.id)?.get(cat) ?? ""));
    };
    const byPrice = (up: boolean) => (a: Token, b: Token) => {
      const [x, y] = [offer.get(a.id)?.price, offer.get(b.id)?.price];
      if (x === undefined || y === undefined) return x === y ? a.id - b.id : x === undefined ? 1 : -1; // listed ones first either way
      return x === y ? a.id - b.id : (x < y) === up ? -1 : 1;
    };
    const order: Record<Sort, (a: Token, b: Token) => number> = {
      price: byPrice(true), dear: byPrice(false), id: (a, b) => a.id - b.id, new: (a, b) => b.id - a.id,
      rare: (a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity) || a.id - b.id,
    };
    return all.filter(fits).sort(order[sort]);
  }, [all, filter, text, sort, offer, rank, traits, book, saved, col.name]);
  const rows = acts.filter((a) => kind === "all" || a.kind === kind).slice(0, 50);
  const filters = <Filters value={filter} set={setFilter} counts={counts} mine={!!saved} />;
  const picked = chosen(filter);
  return (
    <>
      <div className="cp-bar">
        <Tabs label="View" value={tab} onChange={setTab} items={[{ id: "items", label: "Items", count: int(col.totalMinted) }, { id: "activity", label: "Activity" }]} />
        {tab === "items" && (
          <div className="cp-toolbar">
            <Button icon="sliders" aria-label="Filters" aria-expanded={side} onClick={() => (matchMedia("(min-width: 1100px)").matches ? setSide(!side) : setSheet(true))}>Filters{picked ? <span className="cp-count">{picked}</span> : null}</Button>
            <span className="cp-results hide-m" aria-live="polite">{int(shown.length)} {shown.length === 1 ? "item" : "items"}</span>
            <Input className="cp-search" icon="search" type="search" aria-label="Search by number or name" placeholder="Search by number or name" value={text} onChange={(e) => setText(e.target.value)} />
            <Select className="cp-sort" aria-label="Sort" value={sort} onChange={setSort} options={SORTS.filter((s) => s.value !== "rare" || rank.size)} />
            <span className="hide-m"><Seg label="Card size" value={view} onChange={setView} options={[{ value: "grid", icon: "grid", title: "Large cards" }, { value: "dense", icon: "dense", title: "Small cards" }]} /></span>
          </div>
        )}
      </div>
      {tab === "activity" ? (
        <section className="cp-main x-first" aria-label="Activity">
          <div className="x-acthead"><Seg label="Events" value={kind} onChange={setKind} options={[{ value: "all", label: "All" }, { value: "sale", label: "Sales" }, { value: "list", label: "Listings" }, { value: "mint", label: "Mints" }, { value: "transfer", label: "Transfers" }]} /></div>
          <div className="panel act-table">{rows.length ? <ActivityTable rows={rows} cols={new Map([[address.toLowerCase(), col]])} /> : <EmptyState compact title="Nothing here yet" />}</div>
        </section>
      ) : (
        <div className={`cp-body ${side ? "" : "no-side"}`}>
          {side && <aside className="cp-side hide-t" aria-label="Filters">{filters}</aside>}
          <section className="cp-main" aria-label="Items">
            <Chosen value={filter} set={setFilter} okb={okb} />
            {shown.length ? (
              <>
                <div className={`grid-cards ${view === "dense" ? "dense" : side ? "" : "cols-6"}`}>
                  {shown.slice(0, n).map((t, i) => {
                    const l = offer.get(t.id);
                    const forMe = l && !same(l.seller, saved?.nest);
                    return (
                      <NftCard key={t.id} inside col={col} token={t} price={l?.price ?? null} lastSale={sold.get(t.id)} rank={rank.get(t.id)} index={i < PAGE ? i : undefined}
                        action={forMe ? <button type="button" onClick={() => setWanted({ col, token: t, listing: l, name: tokenName(col.name, t.id, book ?? undefined, t) })}>Buy now</button>
                          : !l && same(t.owner, saved?.nest) ? <button type="button" className="secondary" onClick={() => go(itemLink(address, t.id))}>Sell it</button> : undefined} />
                    );
                  })}
                </div>
                {shown.length > n && <div className="x-more"><Button onClick={() => setN(n + PAGE)}>Show more</Button></div>}
              </>
            ) : <EmptyState compact title={all.length ? "Nothing matches" : "No one has minted yet"} action={picked ? <Button size="sm" onClick={() => setFilter(NO_FILTER)}>Clear the filters</Button> : undefined} />}
          </section>
        </div>
      )}
      <Sheet open={sheet} onClose={() => setSheet(false)} title="Filters" footer={<Button block variant="primary" onClick={() => setSheet(false)}>Show {int(shown.length)}</Button>}>{filters}</Sheet>
      <BuyDialog wanted={wanted} close={() => setWanted(null)} />
    </>
  );
}
