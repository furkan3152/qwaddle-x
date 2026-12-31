import type { Activity, Collection } from "../lib/data";
import { isZero, same } from "../lib/data";
import { useApp } from "../state";
import { Icon, type IconName } from "./Icon";
import { Addr, ago, itemLink, okbExact } from "./kit";
import { Table, Td, Th } from "./Data";

const KIND: Record<Activity["kind"], [IconName, string]> = {
  mint: ["sparkle", "Mint"], transfer: ["send", "Transfer"], list: ["tag", "Listed"], cancel: ["x", "Unlisted"], sale: ["cart", "Sale"],
};

export function ActivityTable({ rows, cols }: { rows: Activity[]; cols: Map<string, Pick<Collection, "name" | "address">> }) {
  const { saved } = useApp();
  const who = (a: Activity["from"]) => (isZero(a) ? <span className="faint">—</span> : <Addr a={a} mine={same(a, saved?.nest)} />);
  return (
    <Table caption="Activity">
      <thead><tr><Th>Event</Th><Th>Item</Th><Th num>Price</Th><Th hideM>From</Th><Th hideM>To</Th><Th num>When</Th></tr></thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={`${r.time}-${i}`}>
            <Td><span className={`ev ev-${r.kind}`}><Icon name={KIND[r.kind][0]} size="sm" /> {KIND[r.kind][1]}</span></Td>
            <Td><a className="ev-name" href={`#${itemLink(r.collection, r.tokenId)}`}><span className="hide-m">{cols.get(r.collection.toLowerCase())?.name ?? "NFT"} </span>#{r.tokenId}</a></Td>
            <Td num>{r.price ? `${okbExact(r.price)} OKB` : <span className="faint">—</span>}</Td>
            <Td hideM>{who(r.from)}</Td>
            <Td hideM>{who(r.to)}</Td>
            <Td num><span className="faint">{ago(r.time)}</span></Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
