import { useMemo, useRef, useState } from "react";
import { picture, importImage, LIMITS, palette, reduceColours, sampleSet, uid, type CategoryDraft } from "../../lib/studio";
import { plain } from "../../lib/pieces";
import { Button } from "../Button";
import { Input } from "../Form";
import { Icon } from "../Icon";
import { Callout } from "../parts";

/** Pixel layers from back to front, each with its variants and how often they appear. */
export function ArtLayers({ categories: cats, onChange }: { categories: CategoryDraft[]; onChange: (f: (all: CategoryDraft[]) => CategoryDraft[]) => void }) {
  const files = useRef<HTMLInputElement>(null);
  const target = useRef<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const colours = useMemo(() => palette(cats).length, [cats]);
  const patch = (id: string, x: Partial<CategoryDraft>) => onChange((all) => all.map((c) => (c.id === id ? { ...c, ...x } : c)));

  const add = async (list: File[]) => {
    setError(null);
    try {
      const traits = await Promise.all(list.map(async (x) => ({ id: uid(), weight: 10, pixels: await importImage(x), name: plain(x.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "), LIMITS.name) || "Trait" })));
      onChange((all) => all.map((c) => (c.id === target.current ? { ...c, traits: [...c.traits, ...traits].slice(0, LIMITS.traits) } : c)));
    } catch {
      setError("One of these files is not a picture. Use PNG, GIF or WebP.");
    }
  };
  return (
    <div className="stack loose">
      <p className="muted small">From back to front. Pictures should be 32×32, or a whole multiple of it, with a see-through ground.</p>
      <input ref={files} type="file" accept="image/png,image/gif,image/webp" multiple hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; void add(f); }} />
      {cats.map((c, i) => {
        const total = c.traits.reduce((s, t) => s + (t.weight || 0), 0);
        return (
          <div key={c.id} className="x-layer px-frame">
            <div className="row">
              <Input aria-label="Layer name" value={c.name} onChange={(e) => patch(c.id, { name: e.target.value })} maxLength={32} />
              <Button size="sm" icon="upload" onClick={() => { target.current = c.id; files.current?.click(); }}>Add images</Button>
              <Button size="sm" variant="ghost" icon="up" aria-label="Move back" disabled={!i} onClick={() => onChange((all) => { const n = [...all]; [n[i - 1], n[i]] = [n[i]!, n[i - 1]!]; return n; })} />
              <Button size="sm" variant="danger-ghost" icon="trash" aria-label="Remove layer" onClick={() => onChange((all) => all.filter((x) => x.id !== c.id))} />
            </div>
            {!!c.traits.length && (
              <ul className="x-traits">
                {c.traits.map((t) => {
                  const change = (x: Partial<typeof t>) => patch(c.id, { traits: c.traits.map((y) => (y.id === t.id ? { ...y, ...x } : y)) });
                  return (
                    <li key={t.id}>
                      <img src={picture([t.pixels])} alt="" className="art" />
                      <input aria-label="Trait name" value={t.name} maxLength={32} onChange={(e) => change({ name: e.target.value })} />
                      <label className="small faint"><input aria-label={`Weight of ${t.name}`} inputMode="numeric" value={t.weight || ""} onChange={(e) => change({ weight: Number(e.target.value.replace(/\D/g, "")) })} /> {total ? `${Math.round(((t.weight || 0) / total) * 1000) / 10}%` : ""}</label>
                      <button type="button" aria-label={`Remove ${t.name}`} onClick={() => patch(c.id, { traits: c.traits.filter((x) => x.id !== t.id) })}><Icon name="x" size="sm" /></button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
      <div className="row wrap-row">
        <Button icon="plus" disabled={cats.length >= LIMITS.categories} onClick={() => onChange((all) => [...all, { id: uid(), name: ["Background", "Body", "Eyes", "Hat"][all.length] ?? `Layer ${all.length + 1}`, traits: [] }])}>Add a layer</Button>
        {!cats.length && <Button variant="ghost" icon="sparkle" onClick={() => onChange(() => sampleSet())}>Show me an example</Button>}
      </div>
      {error && <Callout tone="danger" icon="alert">{error}</Callout>}
      {colours > LIMITS.colours && <Callout tone="danger" icon="alert">Your art uses {colours} colours; {LIMITS.colours} fit. <Button size="sm" onClick={() => onChange((all) => reduceColours(all))}>Merge the closest ones</Button></Callout>}
    </div>
  );
}
