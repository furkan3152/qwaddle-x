import { int, LoadError, useLoad } from "../components/kit";
import { EmptyState, Kicker, Skeleton, Stat } from "../components/parts";
import { stats } from "../lib/stats";

export function StatsPage() {
  const { data: s, error, retry } = useLoad(stats, [], 60_000);
  const top = Math.max(1, ...(s?.days.map((d) => d.count) ?? []));
  const rows: [string, number | undefined, string][] = [
    ["Nests opened", s?.nests, "Accounts with no wallet key"],
    ["Nests that signed", s?.active, "Each signature checked by X Layer"],
    ["Came back another day", s?.returned, "Active on two or more days"],
    ["Signed actions", s?.signed, "ML-DSA-65, one per transaction"],
    ["NFTs minted", s?.mints, ""],
    ["Collections launched", s?.collections, ""],
    ["Sales", s?.sales, ""],
    ["Tries at the penguin", s?.attempts, s && s.thieves !== null ? `${int(s.thieves)} came with a wallet of their own${s.ourTries ? `. ${int(s.ourTries)} of ours are not counted` : ""}` : ""],
  ];
  return (
    <div className="page x-statpage">
      <Kicker tone="aurora">Read from X Layer, now</Kicker>
      <h1 className="t-brand-xl x-title">What other people did here</h1>
      <p className="muted x-keynote">Our own {s ? int(s.ours) : ""} accounts are left out. A Nest is not a person: one person can open several. Your browser counted this itself, with no server of ours in between.{s?.capped ? " There is more on chain than this page reads, so these are the latest." : ""}</p>
      {error && <LoadError error={error} retry={retry} />}
      <div className="x-statgrid">
        {rows.map(([label, n, note]) => <div key={label} className="panel">{n === undefined ? <Skeleton h={56} /> : <Stat label={label} value={int(n)} />}{note && <p className="small muted">{note}</p>}</div>)}
      </div>
      <section className="section" aria-labelledby="days">
        <h2 id="days" className="h-md">Actions per day</h2>
        {!s ? <Skeleton h={160} /> : s.days.length ? (
          <div className="panel x-days" role="img" aria-label={s.days.map((d) => `${d.day}: ${d.count}`).join(", ")}>
            {s.days.map((d) => <div key={d.day} className="x-day"><div className="bar" style={{ height: `${(d.count / top) * 100}%` }} /><b className="num">{int(d.count)}</b><span>{d.day.slice(5)}</span></div>)}
          </div>
        ) : <div className="panel"><EmptyState compact title="Nobody yet. You could be the first" /></div>}
      </section>
    </div>
  );
}
