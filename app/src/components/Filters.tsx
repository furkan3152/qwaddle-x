/** The collection page's filters: status, price, quantum history and traits. */
import { useMemo, useState } from "react";
import { parseEthInput } from "../lib/ethText";
import type { History } from "../lib/data";
import { Button } from "./Button";
import { Chip } from "./Badge";
import { Input } from "./Form";
import { Icon } from "./Icon";
import { int } from "./kit";

export interface Filter {
  status: "all" | "listed" | "mine";
  min: bigint | null;
  max: bigint | null;
  history: Set<History>;
  /** Category to chosen values: any of them within one, all of them across several. */
  traits: Map<string, Set<string>>;
}
export const NO_FILTER: Filter = { status: "all", min: null, max: null, history: new Set(), traits: new Map() };
export const chosen = (f: Filter) => (f.status === "all" ? 0 : 1) + (f.min !== null || f.max !== null ? 1 : 0) + f.history.size + [...f.traits.values()].reduce((n, v) => n + v.size, 0);

const WORD: Record<History, string> = { unbroken: "Unbroken", trusted: "Trusted", broken: "Broken" };
const flip = <T,>(set: Set<T>, v: T) => { const s = new Set(set); if (!s.delete(v)) s.add(v); return s; };
const withTrait = (f: Filter, cat: string, v: string): Filter => {
  const traits = new Map(f.traits);
  const s = flip(traits.get(cat) ?? new Set<string>(), v);
  if (s.size) traits.set(cat, s); else traits.delete(cat);
  return { ...f, traits };
};

export interface Counts { total: number; history: Map<History, number>; traits: Map<string, Map<string, number>> }

const Line = ({ name, n, total, on, flip }: { name: string; n: number; total: number; on: boolean; flip: () => void }) => (
  <label className="trow check"><input type="checkbox" checked={on} onChange={flip} /><span className="n">{name}</span><span className="c">{int(n)}</span><span className="p">{total ? `${Math.round((n / total) * 100)}%` : ""}</span></label>
);

export function Filters({ value: f, set, counts, mine }: { value: Filter; set: (f: Filter) => void; counts: Counts; mine: boolean }) {
  const [low, setLow] = useState("");
  const [high, setHigh] = useState("");
  const price = (t: string) => (t.trim() ? parseEthInput(t) ?? null : null);
  return (
    <div className="cp-filters">
      <details className="fsec" open>
        <summary>Status <Icon name="down" size="sm" /></summary>
        <div className="cp-opts" role="radiogroup" aria-label="Status">
          {([["all", "All items"], ["listed", "Buy now"], ...(mine ? [["mine", "Mine"]] : [])] as [Filter["status"], string][]).map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={f.status === v} onClick={() => set({ ...f, status: v })}>{l}</button>
          ))}
        </div>
      </details>
      <details className="fsec" open>
        <summary>Price <Icon name="down" size="sm" /></summary>
        <form className="cp-price" onSubmit={(e) => { e.preventDefault(); set({ ...f, min: price(low), max: price(high) }); }}>
          <div className="row tight"><Input aria-label="Lowest price in OKB" inputMode="decimal" placeholder="Min" value={low} onChange={(e) => setLow(e.target.value)} /><span className="faint">to</span><Input aria-label="Highest price in OKB" inputMode="decimal" placeholder="Max" value={high} onChange={(e) => setHigh(e.target.value)} /></div>
          <div className="row between"><span className="hint">In OKB, listed items only</span><Button size="sm" type="submit">Apply</Button></div>
        </form>
      </details>
      <details className="fsec" open>
        <summary>Quantum history <Icon name="down" size="sm" /></summary>
        <div className="tlist">{(Object.keys(WORD) as History[]).map((h) => <Line key={h} name={WORD[h]} n={counts.history.get(h) ?? 0} total={counts.total} on={f.history.has(h)} flip={() => set({ ...f, history: flip(f.history, h) })} />)}</div>
      </details>
      {counts.traits.size > 0 && (
        <div className="fsec traits">
          <div className="fsec-h">Traits</div>
          {[...counts.traits].map(([cat, values]) => <TraitList key={cat} cat={cat} values={values} on={f.traits.get(cat)} total={counts.total} flip={(v) => set(withTrait(f, cat, v))} />)}
        </div>
      )}
    </div>
  );
}

function TraitList({ cat, values, on, total, flip }: { cat: string; values: Map<string, number>; on?: Set<string>; total: number; flip: (v: string) => void }) {
  const [q, setQ] = useState("");
  const list = useMemo(() => [...values].filter(([v]) => v.toLowerCase().includes(q.toLowerCase())).sort((a, b) => b[1] - a[1]), [values, q]);
  return (
    <details className="tcat">
      <summary>{cat}<span className="tcat-c">{on?.size ? <span className="cp-count">{on.size}</span> : null}{values.size} <Icon name="down" size="sm" /></span></summary>
      {values.size > 12 && <Input className="tsearch" icon="search" aria-label={`Search ${cat}`} placeholder={`Search ${cat.toLowerCase()}`} value={q} onChange={(e) => setQ(e.target.value)} />}
      <div className="tlist">{list.slice(0, 60).map(([v, n]) => <Line key={v} name={v} n={n} total={total} on={!!on?.has(v)} flip={() => flip(v)} />)}</div>
    </details>
  );
}

/** What is chosen, each with its own way out. */
export function Chosen({ value: f, set, okb }: { value: Filter; set: (f: Filter) => void; okb: (n: bigint) => string }) {
  if (!chosen(f)) return null;
  return (
    <div className="cp-chips">
      {f.status !== "all" && <Chip value={f.status === "listed" ? "Buy now" : "Mine"} onRemove={() => set({ ...f, status: "all" })} />}
      {(f.min !== null || f.max !== null) && <Chip label="Price" value={`${f.min !== null ? okb(f.min) : "0"} to ${f.max !== null ? okb(f.max) : "any"} OKB`} onRemove={() => set({ ...f, min: null, max: null })} />}
      {[...f.history].map((h) => <Chip key={h} label="History" value={WORD[h]} onRemove={() => set({ ...f, history: flip(f.history, h) })} />)}
      {[...f.traits].flatMap(([c, vs]) => [...vs].map((v) => <Chip key={`${c}/${v}`} label={c} value={v} onRemove={() => set(withTrait(f, c, v))} />))}
      <Button size="sm" variant="ghost" onClick={() => set(NO_FILTER)}>Clear all</Button>
    </div>
  );
}
