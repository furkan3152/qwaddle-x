import { useMemo, useState } from "react";
import type { Address } from "viem";
import { ActivityTable } from "../components/Activity";
import { Select } from "../components/Form";
import { Addr, colLink, CollectionImg, HistoryMark, HolderMark, int, LoadError, NftCard, okb, useBook, useLoad } from "../components/kit";
import { CopyLink, ShareOnX } from "../components/Share";
import { Manage } from "../components/Manage";
import { MintBox } from "../components/MintBox";
import { Badge, EmptyState, Seg, Skeleton, Stat } from "../components/parts";
import { ButtonLink } from "../components/Button";
import { allTraits, tokenTraits } from "../lib/books";
import { linkError } from "../lib/studio";
import { activity, collection, holderKind, listingsIn, same, tokens } from "../lib/data";
import { useApp } from "../state";

const PAGE = 48;

export function CollectionPage({ address }: { address: Address }) {
  const { saved } = useApp();
  const { data, error, retry } = useLoad(async () => {
    const col = await collection(address);
    if (!col) return { col: null };
    const [all, live, acts, creator] = await Promise.all([tokens(col), listingsIn(col), activity(0, 200), holderKind(col.creator)]);
    return { col, all, live, acts: acts.filter((a) => same(a.collection, address)).slice(0, 30), creator };
  }, [address], 20_000);
  const book = useBook(address);
  const [tab, setTab] = useState<"items" | "activity">("items");
  const [show, setShow] = useState<"all" | "listed" | "mine">("all");
  const [cat, setCat] = useState("");
  const [n, setN] = useState(PAGE);

  const price = useMemo(() => new Map(data?.live?.map((l) => [l.tokenId, l.price])), [data]);
  const shown = useMemo(() => {
    if (!data?.all) return [];
    return data.all
      .filter((k) => (show === "listed" ? price.has(k.id) : show === "mine" ? same(k.owner, saved?.nest) : true))
      .filter((k) => !cat || (book && tokenTraits(book, k).some((t) => `${t.name}: ${t.value}` === cat)))
      .sort((a, b) => {
        const [x, y] = [price.get(a.id), price.get(b.id)];
        if (x !== undefined && y !== undefined) return x < y ? -1 : 1;
        return x !== undefined ? -1 : y !== undefined ? 1 : a.id - b.id;
      });
  }, [data, show, cat, price, book, saved]);

  const traits = useMemo(() => (book ? allTraits(book) : []), [book]);

  if (data && !data.col) {
    return <div className="page"><EmptyState as="h1" title="Not a Qwaddle collection" pose="think" action={<ButtonLink to="/" variant="primary">Back to Explore</ButtonLink>}>This address was not made by Qwaddle, so we show nothing from it and offer no buttons.</EmptyState></div>;
  }
  const col = data?.col;
  if (col && !col.isSealed) {
    return (
      <div className="page">
        <EmptyState as="h1" title={`${col.name} is still being set up`} pose="think" action={same(col.creator, saved?.nest) ? <ButtonLink to="/create" variant="primary">Continue the upload</ButtonLink> : <ButtonLink to="/" variant="primary">Back to Explore</ButtonLink>}>
          Its art is not complete on X Layer yet, so nobody can mint.
        </EmptyState>
      </div>
    );
  }
  const owners = data?.all ? new Set(data.all.map((t) => t.owner.toLowerCase())).size : 0;
  const unbroken = data?.all?.filter((t) => t.history === "unbroken").length ?? 0;
  const floor = data?.live?.length ? data.live.reduce((m, l) => (l.price < m ? l.price : m), data.live[0]!.price) : null;
  return (
    <div className="page x-col">
      {error && <LoadError error={error} retry={retry} />}
      <header className="x-col-head">
        <div className="x-col-art px-frame">{col ? <CollectionImg col={address} /> : <Skeleton h="100%" />}</div>
        <div className="stack loose x-col-info">
          <div className="row wrap-row">
            <h1 className="h-lg">{col?.name ?? <Skeleton w={260} h={34} />}</h1>
            {col?.isGenesis && <Badge tone="gold">By Qwaddle</Badge>}
          </div>
          {col && <p className="muted x-col-desc">{col.description}</p>}
          {col?.link && !linkError(col.link) && <p className="small"><a className="link" href={col.link} target="_blank" rel="noreferrer noopener nofollow">{new URL(col.link).hostname.replace(/^www\./, "")}</a></p>}
          {col && <p className="small row wrap-row">By <Addr a={col.creator} mine={same(col.creator, saved?.nest)} /> <HolderMark kind={data?.creator} /></p>}
          <div className="x-stats panel">
            <Stat label="Floor" value={floor === null ? "—" : okb(floor)} unit={floor === null ? undefined : "OKB"} size="sm" />
            <Stat label="Listed" value={data?.live ? int(data.live.length) : "…"} size="sm" />
            <Stat label="Owners" value={data?.all ? int(owners) : "…"} size="sm" />
            <Stat label="Unbroken" value={data?.all ? (data.all.length ? `${Math.floor((unbroken / data.all.length) * 100)}%` : "—") : "…"} size="sm" />
            <Stat label="Creator fee" value={col ? `${col.royaltyBps / 100}%` : "…"} size="sm" />
          </div>
        </div>
        {col && col.totalMinted < col.maxSupply && <MintBox col={col} className="x-col-mint" />}
      </header>
      {col && (same(col.creator, saved?.nest) ? (
        <div className="panel x-live" role="status">
          <b>{col.name} is live. Send people this link.</b>
          <CopyLink path={colLink(address)} />
          <ShareOnX text={`${col.name} is minting on X Layer. No wallet needed, and a stolen key can't move it.`} path={colLink(address)} />
        </div>
      ) : <div className="row x-share"><ShareOnX text={`${col.name} on X Layer: NFTs that a stolen wallet key can't move.`} path={colLink(address)} /></div>)}
      {col && same(col.creator, saved?.nest) && <Manage col={col} onDone={retry} />}

      <div className="x-bar">
        <Seg label="View" value={tab} onChange={setTab} options={[{ value: "items", label: `Items ${col ? int(col.totalMinted) : ""}` }, { value: "activity", label: "Activity" }]} />
        {tab === "items" && (
          <div className="row wrap-row">
            <Seg label="Show" size="sm" value={show} onChange={(v) => { setShow(v); setN(PAGE); }} options={[{ value: "all", label: "All" }, { value: "listed", label: "For sale" }, ...(saved ? [{ value: "mine" as const, label: "Mine" }] : [])]} />
            {book && traits.length > 0 && (
              <Select aria-label="Trait" value={cat} onChange={(v) => { setCat(v); setN(PAGE); }}
                options={[{ value: "", label: "Any trait" }, ...traits.map((t) => ({ value: `${t.name}: ${t.value}`, label: `${t.name}: ${t.value}` }))]} />
            )}
          </div>
        )}
      </div>
      {tab === "activity" ? (
        <div className="panel act-table">{data?.acts?.length ? <ActivityTable rows={data.acts} cols={new Map(col ? [[address.toLowerCase(), col]] : [])} /> : <EmptyState compact title="No recent activity" />}</div>
      ) : !data?.all ? (
        <div className="grid-cards">{Array.from({ length: 12 }, (_, i) => <Skeleton key={i} h={240} />)}</div>
      ) : shown.length ? (
        <>
          <div className="grid-cards">{shown.slice(0, n).map((t, i) => <NftCard key={t.id} col={col!} token={t} price={price.get(t.id) ?? null} index={i} />)}</div>
          {shown.length > n && <div className="x-more"><button type="button" className="btn secondary" onClick={() => setN(n + PAGE)}>Show more</button></div>}
        </>
      ) : (
        <EmptyState compact title={data.all.length ? "Nothing matches" : "No one has minted yet"} />
      )}
      {!!data?.all?.length && unbroken < data.all.length && <p className="hint x-foot"><HistoryMark history="broken" /> was once in the hands of an ordinary key. <HistoryMark history="trusted" /> was in one of X Layer's own post-quantum accounts.</p>}
    </div>
  );
}
