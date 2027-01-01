/** Buying, from an item's own page and straight from a card. */
import { marketAbi } from "@qwaddle/nest/abi";
import { encodeFunctionData, type Address } from "viem";
import { nestInfo, same, type Collection, type Listing, type Token } from "../lib/data";
import { call } from "../lib/nest";
import { useApp } from "../state";
import { Button } from "./Button";
import { Callout } from "./Feedback";
import { okbExact, TokenImg } from "./kit";
import { Modal } from "./Overlay";

export function useBuy() {
  const { nest, act, pay, openNest, deployment } = useApp();
  /** Into the visitor's own Nest, or into the account named in `elsewhere`. */
  return async (l: Listing, name: string, elsewhere?: Address) => {
    const market = deployment!.market;
    if (elsewhere) {
      await pay(`Buy ${name}`, { to: market, value: l.price, data: encodeFunctionData({ abi: marketAbi, functionName: "buy", args: [l.id, elsewhere] }) }, "It went straight to that account.");
      return;
    }
    const me = await openNest();
    if (!me) return;
    // The Nest pays when it has the money. Otherwise an ordinary wallet does, and the NFT still goes straight into the Nest.
    if (nest && same(nest.address, me.nest) && nest.balance > l.price) {
      await act({ title: `Buy ${name}`, calls: (n) => [call(market, marketAbi, "buy", [l.id, n], l.price)], done: "Paid from your Nest. It is yours." });
      return;
    }
    // A Nest that exists is named by its address: after a recovery its keys no longer lead to it.
    const { deployed } = await nestInfo(me.nest, { main: me.firstMain, recovery: me.firstRecovery });
    await pay(`Buy ${name}`, {
      to: market, value: l.price,
      data: deployed ? encodeFunctionData({ abi: marketAbi, functionName: "buy", args: [l.id, me.nest] })
        : encodeFunctionData({ abi: marketAbi, functionName: "buyIntoNewNest", args: [l.id, me.firstMain, me.firstRecovery] }),
    }, "It went straight into your Nest.");
  };
}

export interface Wanted { col: Pick<Collection, "address" | "name">; token: Token; listing: Listing; name: string }

/** A card's "Buy now" asks once, since a Nest with money in it would pay at once. */
export function BuyDialog({ wanted, close }: { wanted: Wanted | null; close: () => void }) {
  const { saved, nest, busy } = useApp();
  const buy = useBuy();
  if (!wanted) return null;
  const { col, token, listing, name } = wanted;
  return (
    <Modal open onClose={close} title="Buy this NFT" size="sm" footer={<><Button onClick={close}>Cancel</Button><Button variant="primary" icon="cart" loading={!!busy} onClick={() => { close(); void buy(listing, name); }}>Buy now</Button></>}>
      <div className="stack loose">
        <div className="x-buysum"><span className="thumb"><TokenImg col={col.address} token={token} /></span><div><b>{name}</b><div className="muted small">{col.name}</div></div><b className="num">{okbExact(listing.price)} OKB</b></div>
        <Callout tone="aurora" icon="shield">{saved ? "It goes straight into your Nest." : "You make a Nest on the way, and it goes straight in."} {nest && nest.balance > listing.price ? "Your Nest pays." : "An ordinary wallet pays."}</Callout>
      </div>
    </Modal>
  );
}
