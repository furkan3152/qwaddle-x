import { marketAbi } from "@qwaddle/nest/abi";
import { encodeFunctionData, isAddress, type Address } from "viem";
import { useState } from "react";
import { ActivityTable } from "../components/Activity";
import { BirthSignature } from "../components/BirthSignature";
import { Button, ButtonLink } from "../components/Button";
import { Field, Input, PriceInput } from "../components/Form";
import { Icon } from "../components/Icon";
import { Addr, colLink, HistoryLadder, HolderMark, itemLink, LoadError, okb, okbExact, TokenImg, useBook, useLoad } from "../components/kit";
import { Modal } from "../components/Overlay";
import { Badge, Callout, EmptyState, Skeleton } from "../components/parts";
import { tokenName, tokenTraits } from "../lib/books";
import { activity, collection, historyOf, holderKind, nestInfo, isZero, listingFor, same, tokens, type Collection, type Listing } from "../lib/data";
import { ethInputError, parseEthInput } from "../lib/ethText";
import { call, cancelCall, listCalls, sendCall } from "../lib/nest";
import { useApp } from "../state";

const SALE_FEE_BPS = 100;

export function ItemPage({ address, id }: { address: Address; id: number }) {
  const { saved, nest, act, pay, openNest, wallet, deployment, busy } = useApp();
  const { data, error, retry } = useLoad(async () => {
    const col = await collection(address);
    if (!col || id < 1 || id > col.totalMinted) return { col: null };
    const [[row], history, listing, acts] = await Promise.all([tokens(col, id, id), historyOf(address, id), listingFor(address, id), activity(0, 300)]);
    const token = { ...row!, history }; // asked again, in case its holder is no longer what it was
    return { col, token, listing, holder: await holderKind(token.owner), acts: acts.filter((a) => same(a.collection, address) && a.tokenId === id) };
  }, [address, id], 15_000);
  const book = useBook(address) ?? undefined;
  const [modal, setModal] = useState<"list" | "send" | null>(null);
  const [elsewhere, setElsewhere] = useState<string | null>(null);

  if (data && !data.col) return <div className="page"><EmptyState as="h1" title="No such NFT" pose="think" action={<ButtonLink to="/" variant="primary">Back to Explore</ButtonLink>} /></div>;
  const { col, token, listing } = data ?? {};
  // Held by this browser's Nest, or by a connected wallet that X Layer counts as post-quantum.
  const as = wallet?.safe && same(token?.owner, wallet.address) ? wallet.address : undefined;
  const mine = !!as || same(token?.owner, saved?.nest);
  const traits = book && token ? tokenTraits(book, token) : [];
  const name = col ? tokenName(col.name, id, book, token) : "";

  const buy = async (l: Listing) => {
    if (elsewhere) {
      await pay(`Buy ${name}`, { to: deployment!.market, value: l.price, data: encodeFunctionData({ abi: marketAbi, functionName: "buy", args: [l.id, elsewhere as Address] }) }, "It went straight to that account.");
      return;
    }
    const me = await openNest();
    if (!me) return;
    // The Nest pays when it has the money. Otherwise an ordinary wallet does, and the NFT still goes straight into the Nest.
    if (nest && same(nest.address, me.nest) && nest.balance > l.price) {
      await act({ title: `Buy ${name}`, calls: (n) => [call(deployment!.market, marketAbi, "buy", [l.id, n], l.price)], done: "Paid from your Nest. It is yours." });
    } else {
      // A Nest that exists is named by its address: after a recovery its keys no longer lead to it.
      const { deployed } = await nestInfo(me.nest, { main: me.firstMain, recovery: me.firstRecovery });
      await pay(`Buy ${name}`, {
        to: deployment!.market, value: l.price,
        data: deployed ? encodeFunctionData({ abi: marketAbi, functionName: "buy", args: [l.id, me.nest] })
          : encodeFunctionData({ abi: marketAbi, functionName: "buyIntoNewNest", args: [l.id, me.firstMain, me.firstRecovery] }),
      }, "It went straight into your Nest.");
    }
  };

  return (
    <div className="page x-item">
      {error && <LoadError error={error} retry={retry} />}
      <nav className="ip-crumbs" aria-label="Breadcrumb"><a href="#/">Explore</a> <Icon name="arrow" size="sm" /> <a href={`#${colLink(address)}`}>{col?.name ?? "Collection"}</a> <Icon name="arrow" size="sm" /> <span aria-current="page">#{id}</span></nav>
      <div className="split-item x-split">
        <div className="stack loose">
          <div className={`x-frame px-frame ${token?.history === "broken" ? "is-broken" : ""}`}><TokenImg col={address} token={token} /></div>
          {token && !token.seed && <Callout icon="clock">This one is still being drawn. Its art comes from the first block after the mint, so nobody could have known it in advance.</Callout>}
        </div>
        <div className="stack loose">
          <div>
            <h1 className="h-lg">{name || <Skeleton w={280} h={36} />}</h1>
            {col && <p className="row wrap-row small x-of"><a className="link" href={`#${colLink(address)}`}>{col.name}</a>{!name.endsWith(`#${id}`) && ` #${id}`} {col.isGenesis && <Badge tone="gold">By Qwaddle</Badge>}</p>}
            {token && <p className="row wrap-row x-own">Held by <Addr a={token.owner} mine={mine} /> <HolderMark kind={data?.holder} /></p>}
          </div>
          <section className="panel x-buy" aria-label="Price">
            {!data ? <Skeleton h={90} /> : listing ? (
              <>
                <div className="ip-price-k">Price</div>
                <div className="x-price num">{okbExact(listing.price)} <small>OKB</small></div>
                {mine ? (
                  <Button block loading={!!busy} onClick={() => void act({ title: `Unlist ${name}`, as, calls: [cancelCall(deployment!.market, listing.id)], done: "It is no longer for sale." })}>Take it off the market</Button>
                ) : (
                  <>
                    <Button block variant="primary" size="lg" icon="cart" loading={!!busy} disabled={elsewhere !== null && !isAddress(elsewhere)} onClick={() => void buy(listing)}>{elsewhere !== null ? "Buy for that account" : saved ? "Buy into my Nest" : "Buy into a new Nest"}</Button>
                    <Deliver to={elsewhere} setTo={setElsewhere} />
                  </>
                )}
              </>
            ) : (
              <><div className="ip-price-k">Not for sale</div>
                {mine && <Button block variant="primary" size="lg" icon="tag" onClick={() => setModal("list")}>Sell it</Button>}</>
            )}
            {mine && !listing && <Button block icon="send" onClick={() => setModal("send")}>Send it</Button>}
          </section>
          {token && (
            <section className="panel x-history" aria-labelledby="hist">
              <h2 id="hist" className="h-sm">Quantum history</h2>
              <HistoryLadder now={token.history} />
              <p className="muted small">
                {token.history === "unbroken"
                  ? token.moves ? `It changed hands ${token.moves === 1 ? "once" : `${token.moves} times`}, always from Nest to Nest.` : "It has stayed in the Nest it was minted into."
                  : token.history === "trusted" ? "It has been in one of X Layer's own post-quantum accounts. No ordinary key was seen, but the owner of such an account could replace its code, so nobody can prove more."
                  : "It has been in an account an ordinary key controls. Collectors can see that."}
              </p>
            </section>
          )}
          {(!book || book.kind === "layers" || traits.length > 0) && <section className="panel" aria-labelledby="traits">
            <div className="panel-h"><Icon name="layers" className="faint" /><h2 id="traits">Traits</h2></div>
            <div className="panel-b">
              {traits.length ? (
                <ul className="ip-traits">
                  {traits.map((t) => (
                    <li key={t.name} className={`ip-trait px-frame ${t.percent !== null && t.percent < 4 ? "rare" : ""}`}>
                      <div className="k"><span className="truncate">{t.name}</span>{t.percent !== null && t.percent < 4 && <span className="tag">Rare</span>}</div>
                      <div className="v truncate">{t.value}</div>
                      {t.percent !== null && <div className="p">{t.percent < 1 ? t.percent.toFixed(1) : Math.round(t.percent)}% {book?.kind === "layers" ? "chance" : "have it"}</div>}
                    </li>
                  ))}
                </ul>
              ) : <Skeleton h={120} />}
            </div>
          </section>}
          {token?.seed && col && <BirthSignature collection={address} id={id} name={name} path={itemLink(address, id)} />}
        </div>
      </div>
      <section className="section" aria-labelledby="item-acts">
        <h2 id="item-acts" className="h-md">Activity</h2>
        <div className="panel act-table">{data?.acts?.length && col ? <ActivityTable rows={data.acts} cols={new Map([[address.toLowerCase(), col]])} /> : data ? <EmptyState compact title="No recent activity" /> : <Skeleton h={80} />}</div>
      </section>
      {col && <SellModal open={modal === "list"} close={() => setModal(null)} col={col} id={id} name={name} as={as} />}
      {col && <SendModal open={modal === "send"} close={() => setModal(null)} col={col} id={id} name={name} as={as} />}
    </div>
  );
}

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
