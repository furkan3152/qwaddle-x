import { useMemo, useState } from "react";
import { ActivityTable } from "../components/Activity";
import { ButtonLink } from "../components/Button";
import { LoadError, useLoad } from "../components/kit";
import { Seg, SkeletonRows, EmptyState, Skeleton } from "../components/parts";
import { DropCard, minting, Trending } from "../components/Shelves";
import { collections, type Kind } from "../lib/data";
import { market, recentActivity } from "../lib/market";

/** The three lists of the marketplace: every collection, every open mint, everything that happened. */
export function BrowsePage({ view }: { view: "collections" | "drops" | "activity" }) {
  const { data: cols, error, retry } = useLoad(() => collections(), [], 20_000);
  return (
    <div className="page">
      {error && !cols && <LoadError error={error} retry={retry} />}
      {view === "collections" ? <Collections cols={cols} /> : view === "drops" ? <Drops cols={cols} /> : <Everything cols={cols} />}
    </div>
  );
}

type Cols = { cols?: Awaited<ReturnType<typeof collections>> };

function Collections({ cols }: Cols) {
  const { data: figures } = useLoad(async () => (cols ? market(cols, 40) : undefined), [cols?.length], 30_000);
  return <Trending figures={figures} page />;
}

function Drops({ cols }: Cols) {
  const open = cols?.filter(minting).sort((a, b) => Number(b.isGenesis) - Number(a.isGenesis));
  return (
    <>
      <header className="section-head">
        <h1 className="h-lg">Drops</h1>
        <div className="actions"><ButtonLink to="/create" variant="primary" icon="plus">Launch a collection</ButtonLink></div>
      </header>
      {open?.length === 0 ? <EmptyState title="Nothing is minting right now" /> : (
        <div className="x-cols">{open?.map((c) => <DropCard key={c.address} col={c} />) ?? Array.from({ length: 4 }, (_, i) => <Skeleton key={i} h={260} />)}</div>
      )}
    </>
  );
}

function Everything({ cols }: Cols) {
  const { data: acts } = useLoad(recentActivity, [], 15_000);
  const [kind, setKind] = useState<Kind | "all">("all");
  const byAddress = useMemo(() => new Map(cols?.map((c) => [c.address.toLowerCase(), c])), [cols]);
  const rows = acts?.filter((a) => kind === "all" || a.kind === kind).slice(0, 100);
  return (
    <>
      <header className="section-head">
        <h1 className="h-lg">Activity</h1>
        <div className="actions"><Seg label="Events" value={kind} onChange={setKind} options={[{ value: "all", label: "All" }, { value: "sale", label: "Sales" }, { value: "list", label: "Listings" }, { value: "mint", label: "Mints" }, { value: "transfer", label: "Transfers" }]} /></div>
      </header>
      <div className="panel act-table">{!rows || !cols ? <SkeletonRows rows={8} /> : rows.length ? <ActivityTable rows={rows} cols={byAddress} /> : <EmptyState compact title="Nothing here yet" />}</div>
    </>
  );
}
