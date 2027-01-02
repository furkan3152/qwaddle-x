/** What the home page and the browse pages both show: the table of collections and the card of an open mint. */
import { useMemo, useState } from "react";
import { door } from "../lib/passes";
import { tokens, type Collection } from "../lib/data";
import { rows, type Market, type Range } from "../lib/market";
import { ButtonLink } from "./Button";
import { Sparkline, Table, Td, Th } from "./Data";
import { CollectionAvatar, CollectionImg, colLink, int, okb, TokenImg, useLoad } from "./kit";
import { Badge, Kicker, SectionHead, Seg, SkeletonRows } from "./parts";

export const minting = (c: Collection) => c.totalMinted < c.maxSupply && door(c) !== "closed";

/** The first three pieces side by side, or the collection's face while there are fewer. */
function Cover({ col }: { col: Collection }) {
  const { data } = useLoad(() => tokens(col, 1, Math.min(3, col.totalMinted)), [col.address, Math.min(3, col.totalMinted)]);
  const drawn = data?.filter((t) => t.seed) ?? [];
  return drawn.length === 3 ? <div className="x-trio">{drawn.map((t) => <TokenImg key={t.id} col={col.address} token={t} />)}</div> : <CollectionImg col={col.address} />;
}

const mintPrice = (c: Collection) => {
  const wei = door(c) === "early" ? c.terms.earlyPrice : c.terms.publicPrice;
  return wei ? `${okb(wei)} OKB` : "Free";
};

export function Trending({ figures, page }: { figures?: Market; /** On the page of its own. */ page?: boolean }) {
  const [by, setBy] = useState<"trending" | "volume">("trending");
  const [range, setRange] = useState<Range>("7d");
  const table = useMemo(() => (figures ? rows(figures, range, by) : undefined), [figures, range, by]);
  const order = (
    <>
      <Seg label="Order" value={by} onChange={setBy} options={[{ value: "trending", label: "Trending" }, { value: "volume", label: "Top volume" }]} />
      <Seg label="Period" value={range} onChange={setRange} options={[{ value: "24h", label: "24h" }, { value: "7d", label: "7d" }, { value: "all", label: "All" }]} />
    </>
  );
  return (
    <section className="section" aria-labelledby="trend">
      {page ? <header className="section-head"><h1 className="h-lg" id="trend">Collections</h1><div className="actions">{order}</div></header>
        : <SectionHead id="trend" kicker={<Kicker>Market</Kicker>} title="Trending collections" actions={<>{order}<ButtonLink to="/collections" size="sm" iconRight="arrow">See all</ButtonLink></>} />}
      <div className="panel x-trend">
        {!table ? <SkeletonRows rows={4} /> : (
          <Table caption="Collections by activity">
            <thead><tr><Th>Collection</Th><Th num>Floor</Th><Th num>Volume</Th><Th num hideM>Sales</Th><Th num hideM>Mints</Th><Th num hideM>Owners</Th><Th num hideT>Items</Th><Th num hideT>Listed</Th><Th num hideT>Last 7 days</Th></tr></thead>
            <tbody>
              {table.map((r, i) => (
                <tr key={r.col.address}>
                  <Td><div className="coll-cell"><span className="idx num">{i + 1}</span><a href={`#${colLink(r.col.address)}`}><CollectionAvatar col={r.col.address} /><b className="truncate">{r.col.name}</b>{r.col.isGenesis && <Badge tone="gold">By Qwaddle</Badge>}</a></div></Td>
                  <Td num>{r.floor === null ? <span className="faint">—</span> : <b>{okb(r.floor)}<span className="hide-m"> OKB</span></b>}</Td>
                  <Td num>{r.volume ? <b>{okb(r.volume)}<span className="hide-m"> OKB</span></b> : <span className="faint">—</span>}</Td>
                  <Td num hideM>{int(r.sales)}</Td><Td num hideM>{int(r.mints)}</Td><Td num hideM>{int(r.owners)}</Td>
                  <Td num hideT>{int(r.col.totalMinted)}</Td><Td num hideT>{int(r.listed)}</Td>
                  <Td num hideT>{r.week.some(Boolean) ? <Sparkline values={r.week} label={`Mints and sales on each of the last seven days: ${r.week.join(", ")}`} /> : <span className="faint">Quiet</span>}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </div>
    </section>
  );
}

/** A collection people can mint now or soon. */
export function DropCard({ col }: { col: Collection }) {
  return (
    <a className="hm-dcard px-frame" href={`#${colLink(col.address)}`}>
      <div className="hm-dcard-cov x-cov"><Cover col={col} /></div>
      <div className="hm-dcard-bd">
        <div className="row"><CollectionAvatar col={col.address} size={40} /><b className="hm-dcard-nm truncate">{col.name}</b>{door(col) === "soon" ? <Badge tone="soon">Soon</Badge> : <Badge tone="live">Live</Badge>}</div>
        <div className="hm-dcard-ft">
          <span>Minted <b className="num">{int(col.totalMinted)} / {int(col.maxSupply)}</b></span>
          <span className="r">Price <b className="num">{mintPrice(col)}</b></span>
        </div>
      </div>
    </a>
  );
}
