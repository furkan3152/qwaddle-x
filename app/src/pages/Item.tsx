import { marketAbi } from "@qwaddle/nest/abi";
import { encodeFunctionData, isAddress, type Address } from "viem";
import { useState } from "react";
import { ActivityTable } from "../components/Activity";
import { Button, ButtonLink } from "../components/Button";
import { Field, Input, PriceInput } from "../components/Form";
import { Icon } from "../components/Icon";
import { Addr, colLink, HistoryMark, HolderMark, LoadError, okb, okbExact, TokenImg, useLoad, useSchema } from "../components/kit";
import { Modal } from "../components/Overlay";
import { Callout, EmptyState, Skeleton } from "../components/parts";
import { traitsOf } from "../lib/art";
import { activity, collection, holderKind, listings, same, tokens, type Collection, type Listing } from "../lib/data";
import { ethInputError, parseEthInput } from "../lib/ethText";
import { cancelCall, listCalls, sendCall } from "../lib/nest";
import { useApp } from "../state";

const SALE_FEE_BPS = 100;

export function ItemPage({ address, id }: { address: Address; id: number }) {
  const { saved, nest, act, pay, deployment, busy, setDialog } = useApp();
  const { data, error, retry } = useLoad(async () => {
    const col = await collection(address);
    if (!col || id < 1 || id > col.totalMinted) return { col: null };
    const [[token], live, acts] = await Promise.all([tokens(col, id, id), listings(), activity(0, 300)]);
    return {
      col, token: token!, listing: live.find((l) => same(l.collection, address) && l.tokenId === id) ?? null, holder: await holderKind(token!.owner),
      acts: acts.filter((a) => same(a.collection, address) && a.tokenId === id),
    };
  }, [address, id], 15_000);
  const schema = useSchema(address);
  const [modal, setModal] = useState<"list" | "send" | null>(null);

  if (data && !data.col) return <div className="page"><EmptyState as="h1" title="No such NFT" pose="think" action={<ButtonLink to="/" variant="primary">Back to Explore</ButtonLink>} /></div>;
  const { col, token, listing } = data ?? {};
  const mine = same(token?.owner, saved?.nest);
  const traits = schema && token?.seed ? traitsOf(schema, token.seed) : null;

  const buy = async (l: Listing) => {
    if (!saved) return setDialog("open-nest");
    const args = nest?.deployed
      ? encodeFunctionData({ abi: marketAbi, functionName: "buy", args: [l.id, saved.nest] })
      : encodeFunctionData({ abi: marketAbi, functionName: "buyIntoNewNest", args: [l.id, saved.firstMain, saved.firstRecovery] });
    // Paid by the Nest when it has the money, by an ordinary wallet otherwise.
    if (nest?.deployed && nest.balance >= l.price) {
      await act({ title: `Buy #${l.tokenId}`, calls: [{ to: deployment!.market, value: l.price, data: args }], done: "Paid from your Nest. It is yours." });
    } else await pay(`Buy #${l.tokenId}`, { to: deployment!.market, value: l.price, data: args }, "It went straight into your Nest.");
  };

  return (
    <div className="page x-item">
      {error && <LoadError error={error} retry={retry} />}
      <nav className="ip-crumbs" aria-label="Breadcrumb"><a href="#/">Explore</a> <Icon name="arrow" size="sm" /> <a href={`#${colLink(address)}`}>{col?.name ?? "Collection"}</a> <Icon name="arrow" size="sm" /> <span aria-current="page">#{id}</span></nav>
      <div className="split-item x-split">
        <div className="stack loose">
          <div className={`x-frame px-frame ${token && !token.unbroken ? "is-broken" : ""}`}><TokenImg col={address} token={token} /></div>
          {token && !token.seed && <Callout icon="clock">This one is still being drawn. Its art comes from the first block after the mint, so nobody could have known it in advance.</Callout>}
        </div>
        <div className="stack loose">
          <div>
            <h1 className="h-lg">{col ? `${col.name} #${id}` : <Skeleton w={280} h={36} />}</h1>
            {token && <p className="row wrap-row x-own">Held by <Addr a={token.owner} mine={mine} /> <HolderMark kind={data?.holder} /></p>}
          </div>
          <section className="panel x-buy" aria-label="Price">
            {!data ? <Skeleton h={90} /> : listing ? (
              <>
                <div className="ip-price-k">Price</div>
                <div className="x-price num">{okbExact(listing.price)} <small>OKB</small></div>
                {mine ? (
                  <Button block loading={!!busy} onClick={() => void act({ title: `Unlist #${id}`, calls: [cancelCall(deployment!.market, listing.id)], done: "It is no longer for sale." })}>Take it off the market</Button>
                ) : (
                  <Button block variant="primary" size="lg" icon="cart" loading={!!busy} onClick={() => void buy(listing)}>{saved ? "Buy into my Nest" : "Open a Nest and buy"}</Button>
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
              <HistoryMark unbroken={token.unbroken} long />
              <p className="muted small">
                {token.unbroken
                  ? token.moves ? `It changed hands ${token.moves === 1 ? "once" : `${token.moves} times`}, always between accounts no ordinary key controls.` : "It has stayed in the Nest it was minted into."
                  : "It was moved to an account an ordinary key controls. Collectors can see that forever."}
              </p>
            </section>
          )}
          <section className="panel" aria-labelledby="traits">
            <div className="panel-h"><Icon name="layers" className="faint" /><h2 id="traits">Traits</h2></div>
            <div className="panel-b">
              {traits && schema ? (
                <ul className="ip-traits">
                  {schema.categories.map((c, i) => {
                    const t = c.traits[traits[i]!]!;
                    const p = (t.weight / c.totalWeight) * 100;
                    return (
                      <li key={c.name} className={`ip-trait px-frame ${p < 4 ? "rare" : ""}`}>
                        <div className="k"><span className="truncate">{c.name}</span>{p < 4 && <span className="tag">Rare</span>}</div>
                        <div className="v truncate">{t.name}</div>
                        <div className="p">{p < 1 ? p.toFixed(1) : Math.round(p)}% chance</div>
                      </li>
                    );
                  })}
                </ul>
              ) : <Skeleton h={120} />}
            </div>
          </section>
        </div>
      </div>
      <section className="section" aria-labelledby="item-acts">
        <h2 id="item-acts" className="h-md">Activity</h2>
        <div className="panel act-table">{data?.acts?.length && col ? <ActivityTable rows={data.acts} cols={new Map([[address.toLowerCase(), col]])} /> : <Skeleton h={80} />}</div>
      </section>
      {col && <SellModal open={modal === "list"} close={() => setModal(null)} col={col} id={id} />}
      {col && <SendModal open={modal === "send"} close={() => setModal(null)} col={col} id={id} />}
    </div>
  );
}

function SellModal({ open, close, col, id }: { open: boolean; close: () => void; col: Collection; id: number }) {
  const { act, deployment, busy } = useApp();
  const [text, setText] = useState("");
  const price = parseEthInput(text);
  const bad = text ? ethInputError(text) : null;
  const go = async () => {
    close();
    await act({ title: `List #${id}`, calls: listCalls(deployment!.market, col.address, id, price!), done: "It stays in your Nest until someone buys it." });
  };
  return (
    <Modal open={open} onClose={close} title={`Sell ${col.name} #${id}`} footer={<><Button onClick={close}>Cancel</Button><Button variant="primary" disabled={!price || !!bad} loading={!!busy} onClick={() => void go()}>List it</Button></>}>
      <div className="stack loose">
        <Field label="Price in OKB" error={bad}>{(fid, by) => <PriceInput id={fid} aria-describedby={by} inputMode="decimal" placeholder="0.00" value={text} onChange={(e) => setText(e.target.value)} data-autofocus />}</Field>
        {!!price && !bad && (
          <div className="kv">
            <div className="r"><span>Creator ({col.royaltyBps / 100}%)</span><span className="num">{okb((price * BigInt(col.royaltyBps)) / 10000n, 6)} OKB</span></div>
            <div className="r"><span>Qwaddle (1%)</span><span className="num">{okb((price * BigInt(SALE_FEE_BPS)) / 10000n, 6)} OKB</span></div>
            <div className="r total"><span>Your Nest gets</span><span className="num">{okb(price - (price * BigInt(col.royaltyBps + SALE_FEE_BPS)) / 10000n, 6)} OKB</span></div>
          </div>
        )}
      </div>
    </Modal>
  );
}

function SendModal({ open, close, col, id }: { open: boolean; close: () => void; col: Collection; id: number }) {
  const { act, saved, busy } = useApp();
  const [to, setTo] = useState("");
  const ok = isAddress(to) && !same(to, saved?.nest) && !/^0x0+$/.test(to);
  const { data: kind } = useLoad(async () => (ok ? holderKind(to as Address) : null), [to]);
  const go = async () => {
    close();
    await act({ title: `Send #${id}`, calls: [sendCall(col.address, saved!.nest, to as Address, id)], done: "Sent." });
  };
  return (
    <Modal open={open} onClose={close} title={`Send ${col.name} #${id}`} footer={<><Button onClick={close}>Cancel</Button><Button variant={kind === "ordinary" ? "danger" : "primary"} disabled={!ok || !kind} loading={!!busy} onClick={() => void go()}>{kind === "ordinary" ? "Send and break its history" : "Send"}</Button></>}>
      <div className="stack loose">
        <Field label="To" error={to && !isAddress(to) ? "That is not an address" : null}>{(fid) => <Input id={fid} mono placeholder="0x…" value={to} onChange={(e) => setTo(e.target.value.trim())} data-autofocus />}</Field>
        {ok && kind && <HolderMark kind={kind} />}
        {ok && kind === "ordinary" && <Callout tone="danger" icon="alert">An old-style key controls that address, or it is a Nest that has not been used yet. The NFT will be marked Broken forever.</Callout>}
      </div>
    </Modal>
  );
}
