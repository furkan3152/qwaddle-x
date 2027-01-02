import type { Address } from "viem";
import { ActivityTable } from "../components/Activity";
import { ButtonLink } from "../components/Button";
import { Icon } from "../components/Icon";
import { HolderMark, int, LoadError, NftCard, short, useLoad } from "../components/kit";
import { CopyAddress, EmptyState, SectionHead, Skeleton, Stat } from "../components/parts";
import { Qelvin } from "../components/Qelvin";
import { explorerAddress } from "../lib/config";
import { activity, collectionsBy, collectionsOf, holderKind, listings, same, tokens } from "../lib/data";

/** Anyone's account: what it holds, what it made and what it did. */
export function ProfilePage({ address }: { address: Address }) {
  const { data, error, retry } = useLoad(async () => {
    const [kind, cols, made, live, acts] = await Promise.all([holderKind(address), collectionsOf(address), collectionsBy(address), listings(300), activity(0, 500)]);
    const held = (await Promise.all(cols.filter((c) => c.isSealed).map(async (col) => (await tokens(col)).filter((t) => same(t.owner, address)).map((token) => ({ col, token }))))).flat();
    return { kind, held, made: made.filter((c) => c.isSealed), live, acts: acts.filter((a) => same(a.from, address) || same(a.to, address)).slice(0, 20), cols: new Map([...cols, ...made].map((c) => [c.address.toLowerCase(), c])) };
  }, [address], 30_000);
  const link = explorerAddress(address);
  const price = (col: Address, id: number) => data?.live.find((l) => same(l.collection, col) && l.tokenId === id)?.price ?? null;
  return (
    <div className="page">
      {error && <LoadError error={error} retry={retry} />}
      <header className="panel x-profile">
        <Qelvin pose="idle" size={80} />
        <div className="stack">
          <h1 className="h-lg num">{short(address)}</h1>
          <div className="row wrap-row"><CopyAddress address={address} chars={6} label="Copy this address" /><HolderMark kind={data?.kind} />{link && <a className="link small" href={link} target="_blank" rel="noreferrer noopener">Explorer <Icon name="ext" size="sm" /></a>}</div>
        </div>
        <div className="x-nest-stats"><Stat label="NFTs" value={data ? int(data.held.length) : "…"} /><Stat label="Collections made" value={data ? int(data.made.length) : "…"} /></div>
      </header>
      <section className="section" aria-labelledby="held">
        <SectionHead id="held" title="Collected" />
        {!data ? <div className="grid-cards cols-6">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={240} />)}</div>
          : data.held.length ? <div className="grid-cards cols-6">{data.held.slice(0, 120).map(({ col, token }, i) => <NftCard key={col.address + token.id} col={col} token={token} index={i} price={price(col.address, token.id)} />)}</div>
          : <EmptyState compact title="Nothing from Qwaddle here" action={<ButtonLink to="/" size="sm">Discover</ButtonLink>} />}
      </section>
      <section className="section" aria-labelledby="did">
        <SectionHead id="did" title="Activity" />
        <div className="panel act-table">{data?.acts.length ? <ActivityTable rows={data.acts} cols={data.cols} /> : data ? <EmptyState compact title="No recent activity" /> : <Skeleton h={80} />}</div>
      </section>
    </div>
  );
}
