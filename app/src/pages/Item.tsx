import { useMemo, useState, type ReactNode } from "react";
import { isAddress, type Address } from "viem";
import { ActivityTable } from "../components/Activity";
import { BirthSignature } from "../components/BirthSignature";
import { Button, ButtonLink } from "../components/Button";
import { useBuy } from "../components/Buy";
import { Field, Input, PriceInput } from "../components/Form";
import { Icon } from "../components/Icon";
import { Addr, CollectionAvatar, colLink, HistoryLadder, HistoryMark, HolderMark, int, itemLink, LoadError, NftCard, okb, okbExact, TokenImg, useBook, useLoad } from "../components/kit";
import { Modal } from "../components/Overlay";
import { Badge, Callout, CopyAddress, EmptyState, SectionHead, Seg, Skeleton } from "../components/parts";
import { tokenName, tokenTraits } from "../lib/books";
import { CHAIN_NAME, explorerAddress } from "../lib/config";
import { collection, historyOf, holderKind, isZero, listingFor, listingsIn, same, tokens, type Collection } from "../lib/data";
import { floorOf, lastSales, ranks, recentActivity } from "../lib/market";
import { ethInputError, parseEthInput } from "../lib/ethText";
import { cancelCall, listCalls, sendCall } from "../lib/nest";
import { useApp } from "../state";

const SALE_FEE_BPS = 100;

export function ItemPage({ address, id }: { address: Address; id: number }) {
  const { saved, act, wallet, deployment, busy } = useApp();
  const buy = useBuy();
  const { data, error, retry } = useLoad(async () => {
    const col = await collection(address);
    if (!col || id < 1 || id > col.totalMinted) return { col: null };
    const [[row], history, listing, acts] = await Promise.all([tokens(col, id, id), historyOf(address, id), listingFor(address, id), recentActivity()]);
    const token = { ...row!, history }; // asked again, in case its holder is no longer what it was
    return { col, token, listing, holder: await holderKind(token.owner), acts: acts.filter((a) => same(a.collection, address) && a.tokenId === id) };
  }, [address, id], 15_000);
  const book = useBook(address) ?? undefined;
  // The rest of the collection comes on its own, so this NFT never waits for it.
  const { data: around } = useLoad(async () => {
    const col = await collection(address);
    if (!col) return undefined;
    const [all, live] = await Promise.all([tokens(col), listingsIn(col)]);
    return { all, live };
  }, [address], 60_000);
  const rank = useMemo(() => (book && around ? ranks(book, around.all).get(id) : undefined), [book, around, id]);
  const [kind, setKind] = useState<"all" | "sale" | "list" | "transfer">("all");
  const [modal, setModal] = useState<"list" | "send" | null>(null);
  const [elsewhere, setElsewhere] = useState<string | null>(null);

  if (data && !data.col) return <div className="page"><EmptyState as="h1" title="No such NFT" pose="think" action={<ButtonLink to="/" variant="primary">Back to Discover</ButtonLink>} /></div>;
  const { col, token, listing } = data ?? {};
  // Held by this browser's Nest, or by a connected wallet that X Layer counts as post-quantum.
  const as = wallet?.safe && same(token?.owner, wallet.address) ? wallet.address : undefined;
  const mine = !!as || same(token?.owner, saved?.nest);
  const traits = book && token ? tokenTraits(book, token) : [];
  const name = col ? tokenName(col.name, id, book, token) : "";

  const offers = new Map(around?.live.map((l) => [l.tokenId, l.price]));
  const floor = around ? floorOf(around.live) : null;
  const last = data?.acts ? lastSales(data.acts).get(id) : undefined;
  const top = traits.filter((t) => t.percent !== null && t.value !== "None").sort((a, b) => a.percent! - b.percent!)[0];
  const rows = data?.acts?.filter((a) => kind === "all" || a.kind === kind) ?? [];
  // What is for sale first, then the nearest numbers.
  const more = (around?.all ?? []).filter((t) => t.id !== id).sort((a, b) => Number(offers.has(b.id)) - Number(offers.has(a.id)) || Math.abs(a.id - id) - Math.abs(b.id - id)).slice(0, 6);

  return (
    <div className="page x-item">
      {error && <LoadError error={error} retry={retry} />}
      <nav className="ip-crumbs" aria-label="Breadcrumb"><a href="#/">Discover</a> <Icon name="arrow" size="sm" /> <a href={`#${colLink(address)}`}>{col?.name ?? "Collection"}</a> <Icon name="arrow" size="sm" /> <span aria-current="page">#{id}</span></nav>
      <div className="split-item">
        <div className="ip-left">
          <div className="ip-frame">
            <div className="ip-mat">
              <div className="ip-art">
                <TokenImg col={address} token={token} />
                {token && token.history !== "unbroken" && <div className="ip-frame-tl"><HistoryMark history={token.history} /></div>}
              </div>
            </div>
            {col && <span className="ip-plaque"><span className="truncate">{col.name}</span> <b>#{id}</b></span>}
          </div>
          {token && !token.seed && <Callout icon="clock">This one is still being drawn. Its art comes from the first block after the mint, so nobody could have known it in advance.</Callout>}
          {token?.seed && col && <BirthSignature collection={address} id={id} name={name} path={itemLink(address, id)} />}
          {col && (
            <section className="panel ip-dets" aria-labelledby="dets">
              <div className="panel-h"><Icon name="layers" className="faint" /><h2 id="dets">Details</h2></div>
              <dl className="panel-b">
                <Detail k="Contract"><CopyAddress address={address} label="Copy the contract's address" />{explorerAddress(address) && <a className="ip-ext" href={explorerAddress(address)!} target="_blank" rel="noreferrer noopener" aria-label="See the contract in the explorer"><Icon name="ext" size="sm" /></a>}</Detail>
                <Detail k="Token number">{id}</Detail>
                <Detail k="Standard">ERC-721</Detail>
                <Detail k="Chain">{CHAIN_NAME}</Detail>
                <Detail k="Art">{book?.kind === "remote" ? "On IPFS" : book?.kind === "gallery" ? "Whole on X Layer" : "Whole on X Layer, 32×32"}</Detail>
                <Detail k="Creator earnings">{col.royaltyBps / 100}%</Detail>
                <Detail k="Market fee">1%</Detail>
              </dl>
            </section>
          )}
        </div>
        <div className="ip-info">
          <div className="ip-head">
            {col && <div className="row wrap-row"><CollectionAvatar col={address} size={28} /><a className="link" href={`#${colLink(address)}`}>{col.name}</a>{col.isGenesis && <Badge tone="gold">By Qwaddle</Badge>}{rank && <span className={`rank ${rank <= 10 ? "top" : ""}`}>Rarity rank #{int(rank)} of {int(col.totalMinted)}</span>}</div>}
            <h1 className="h-lg">{name || <Skeleton w={280} h={36} />}</h1>
            {token && <p className="row wrap-row x-own">Owned by <Addr a={token.owner} mine={mine} /> <HolderMark kind={data?.holder} /></p>}
          </div>
          <section className="panel" aria-label="Price">
            <div className="panel-h"><Icon name={listing ? "tag" : "clock"} className="faint" /><h2>{!data ? "…" : listing ? "For sale" : "Not listed"}</h2>{listing && <Badge tone="ice">Fixed price</Badge>}</div>
            <div className="panel-b x-buy">
              {!data ? <Skeleton h={90} /> : listing ? (
                <>
                  <div className="ip-price-k">Current price</div>
                  <div className="x-price num">{okbExact(listing.price)} <small>OKB</small></div>
                  {mine ? (
                    <Button block loading={!!busy} onClick={() => void act({ title: `Unlist ${name}`, as, calls: [cancelCall(deployment!.market, listing.id)], done: "It is no longer for sale." })}>Take it off the market</Button>
                  ) : (
                    <>
                      <Button block variant="primary" size="lg" icon="cart" loading={!!busy} disabled={elsewhere !== null && !isAddress(elsewhere)} onClick={() => void buy(listing, name, elsewhere ? (elsewhere as Address) : undefined)}>{elsewhere !== null ? "Buy for that account" : saved ? "Buy into my Nest" : "Buy into a new Nest"}</Button>
                      <Deliver to={elsewhere} setTo={setElsewhere} />
                    </>
                  )}
                </>
              ) : mine ? <Button block variant="primary" size="lg" icon="tag" onClick={() => setModal("list")}>Sell it</Button> : <p className="muted">Its owner is not selling it now.</p>}
              {mine && !listing && <Button block icon="send" onClick={() => setModal("send")}>Send it</Button>}
              <div className="x-facts"><span>Floor <b>{around ? (floor === null ? "—" : `${okb(floor)} OKB`) : "…"}</b></span><span>Last sale <b>{last === undefined ? "—" : `${okb(last)} OKB`}</b></span>{top && <span>Rarest trait <b>{top.value}</b></span>}</div>
              {!mine && <Callout tone="aurora" icon="shield">What you buy goes straight into your Nest. A stolen wallet key cannot move it from there.</Callout>}
            </div>
          </section>
          {(!book || book.kind === "layers" || traits.length > 0) && <section className="panel" aria-labelledby="traits">
            <div className="panel-h"><Icon name="tag" className="faint" /><h2 id="traits">Traits</h2><span className="faint num">{traits.length || ""}</span></div>
            <div className="panel-b">
              {traits.length ? (
                <ul className="ip-traits">
                  {traits.map((t) => (
                    <li key={t.name} className={`ip-trait px-frame ${t.percent !== null && t.percent < 4 ? "rare" : ""}`}>
                      <div className="k"><span className="truncate">{t.name}</span>{t.percent !== null && t.percent < 4 && <span className="tag">Rare</span>}</div>
                      <div className="v truncate">{t.value}</div>
                      {t.percent !== null && <><div className="p">{t.percent < 1 ? t.percent.toFixed(1) : Math.round(t.percent)}% {book?.kind === "layers" ? "chance" : "have it"}</div><div className="x-meter" aria-hidden><i style={{ width: `${Math.max(4, t.percent)}%` }} /></div></>}
                    </li>
                  ))}
                </ul>
              ) : <Skeleton h={120} />}
            </div>
          </section>}
          {token && (
            <section className="panel" aria-labelledby="hist">
              <div className="panel-h"><Icon name="shield" className="faint" /><h2 id="hist">Quantum history</h2></div>
              <div className="panel-b x-history">
                <HistoryLadder now={token.history} />
                <p className="muted small">
                  {token.history === "unbroken"
                    ? token.moves ? `It changed hands ${token.moves === 1 ? "once" : `${token.moves} times`}, always from Nest to Nest.` : "It has stayed in the Nest it was minted into."
                    : token.history === "trusted" ? "It has been in one of X Layer's own post-quantum accounts. No ordinary key was seen, but the owner of such an account could replace its code, so nobody can prove more."
                    : "It has been in an account an ordinary key controls. Collectors can see that."}
                </p>
              </div>
            </section>
          )}
          <section className="panel act-table" aria-labelledby="item-acts">
            <div className="panel-h"><Icon name="activity" className="faint" /><h2 id="item-acts">Activity</h2><Seg size="sm" label="Events" value={kind} onChange={setKind} options={[{ value: "all", label: "All" }, { value: "sale", label: "Sales" }, { value: "list", label: "Listings" }, { value: "transfer", label: "Transfers" }]} /></div>
            {!data ? <Skeleton h={80} /> : rows.length && col ? <ActivityTable rows={rows} cols={new Map([[address.toLowerCase(), col]])} /> : <EmptyState compact title="Nothing here" />}
          </section>
        </div>
      </div>
      {!!more.length && col && (
        <section className="section" aria-labelledby="more">
          <SectionHead id="more" title="More from this collection" actions={<ButtonLink to={colLink(address)} size="sm" iconRight="arrow">View collection</ButtonLink>} />
          <div className="grid-cards cols-6">{more.map((t) => <NftCard key={t.id} inside col={col} token={t} price={offers.get(t.id) ?? null} />)}</div>
        </section>
      )}
      {col && <SellModal open={modal === "list"} close={() => setModal(null)} col={col} id={id} name={name} as={as} />}
      {col && <SendModal open={modal === "send"} close={() => setModal(null)} col={col} id={id} name={name} as={as} />}
    </div>
  );
}

const Detail = ({ k, children }: { k: string; children: ReactNode }) => <div className="ip-dets-r"><dt>{k}</dt><dd className="row tight">{children}</dd></div>;

/** Buying for someone else, or straight into an OKX post-quantum account. */
function Deliver({ to, setTo }: { to: string | null; setTo: (t: string | null) => void }) {
  const ok = !!to && isAddress(to);
  const { data: kind } = useLoad(async () => (ok ? holderKind(to as Address) : null), [to]);
  if (to === null) return <button type="button" className="x-linkbtn small" onClick={() => setTo("")}>Send it to my OKX post-quantum account instead</button>;
  return (
    <div className="stack x-deliver">
      <Field label="Account that receives it" error={to && !ok ? "That is not an address" : null}>{(fid) => <Input id={fid} mono placeholder="0x…" value={to} onChange={(e) => setTo(e.target.value.trim())} />}</Field>
      {ok && kind && <HolderMark kind={kind} />}
      {ok && kind === "ordinary" && <Callout tone="danger" icon="alert">An old-style key controls that address. The NFT would be marked Broken forever.</Callout>}
      <button type="button" className="x-linkbtn small" onClick={() => setTo(null)}>Use my Nest</button>
    </div>
  );
}

interface ModalProps { open: boolean; close: () => void; col: Collection; id: number; name: string; as?: Address }

function SellModal({ open, close, col, id, name, as }: ModalProps) {
  const { act, deployment, busy } = useApp();
  const [text, setText] = useState("");
  const price = parseEthInput(text);
  const bad = text ? ethInputError(text) : null;
  const go = async () => {
    close();
    await act({ title: `List ${name}`, as, calls: listCalls(deployment!.market, col.address, id, price!), done: "It stays with you until someone buys it, for up to 60 days." });
  };
  return (
    <Modal open={open} onClose={close} title={`Sell ${name}`} footer={<><Button onClick={close}>Cancel</Button><Button variant="primary" disabled={!price || !!bad} loading={!!busy} onClick={() => void go()}>List it</Button></>}>
      <div className="stack loose">
        <Field label="Price in OKB" error={bad}>{(fid, by) => <PriceInput id={fid} aria-describedby={by} inputMode="decimal" placeholder="0.00" value={text} onChange={(e) => setText(e.target.value)} data-autofocus />}</Field>
        {!!price && !bad && (
          <div className="kv">
            <div className="r"><span>Creator ({col.royaltyBps / 100}%)</span><span className="num">{okb((price * BigInt(col.royaltyBps)) / 10000n, 6)} OKB</span></div>
            <div className="r"><span>Qwaddle (1%)</span><span className="num">{okb((price * BigInt(SALE_FEE_BPS)) / 10000n, 6)} OKB</span></div>
            <div className="r total"><span>You get</span><span className="num">{okb(price - (price * BigInt(col.royaltyBps + SALE_FEE_BPS)) / 10000n, 6)} OKB</span></div>
          </div>
        )}
      </div>
    </Modal>
  );
}

function SendModal({ open, close, col, id, name, as }: ModalProps) {
  const { act, saved, busy } = useApp();
  const me = as ?? saved?.nest;
  const [to, setTo] = useState("");
  const ok = isAddress(to) && !same(to, me) && !isZero(to);
  const { data: kind } = useLoad(async () => (ok ? holderKind(to as Address) : null), [to]);
  const go = async () => {
    close();
    await act({ title: `Send ${name}`, as, calls: [sendCall(col.address, me!, to as Address, id)], done: "Sent." });
  };
  return (
    <Modal open={open} onClose={close} title={`Send ${name}`} footer={<><Button onClick={close}>Cancel</Button><Button variant={kind === "ordinary" ? "danger" : "primary"} disabled={!ok || !kind} loading={!!busy} onClick={() => void go()}>{kind === "ordinary" ? "Send and break its history" : "Send"}</Button></>}>
      <div className="stack loose">
        <Field label="To" hint="Send it to another Nest and it keeps its clean record. In an ordinary wallet it is marked Broken forever, because a stolen key could move it there." error={to && !isAddress(to) ? "That is not an address" : null}>{(fid) => <Input id={fid} mono placeholder="0x…" value={to} onChange={(e) => setTo(e.target.value.trim())} data-autofocus />}</Field>
        {ok && kind && <HolderMark kind={kind} />}
        {ok && kind === "ordinary" && <Callout tone="danger" icon="alert">An old-style key controls that address, or it is a Nest that has not been used yet. The NFT will be marked Broken forever.</Callout>}
      </div>
    </Modal>
  );
}
