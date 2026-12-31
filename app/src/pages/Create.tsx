import { collectionAbi, qwaddleAbi } from "@qwaddle/nest/abi";
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import { decodeEventLog, isAddress, zeroHash, type Address, type Hex } from "viem";
import { useMemo, useRef, useState } from "react";
import { Button } from "../components/Button";
import { Checkbox, Field, Input, PriceInput, Textarea } from "../components/Form";
import { Icon } from "../components/Icon";
import { colLink } from "../components/kit";
import { Callout, Kicker, SectionHead } from "../components/parts";
import { Qelvin } from "../components/Qelvin";
import { CHAIN_ID } from "../lib/config";
import { ethInputError, parseEthInput } from "../lib/ethText";
import { call } from "../lib/nest";
import { encode, importImage, LIMITS, palette, reduceColours, textError, uid, type CategoryDraft, type Pixels } from "../lib/studio";
import { go } from "../router";
import { useApp } from "../state";

/** Bytes of layers per transaction. */
const CHUNK = 12_000;

function toUrl(layers: Pixels[]): string {
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d")!;
  for (const l of layers) l.forEach((p, i) => { if (p >= 0) { g.fillStyle = `#${p.toString(16).padStart(6, "0")}`; g.fillRect(i % 32, i >> 5, 1, 1); } });
  return c.toDataURL();
}

export function CreatePage() {
  const { saved, setDialog, act, deployment, busy, tell } = useApp();
  const [f, setF] = useState({ name: "", symbol: "", description: "", supply: "333", price: "0", per: "1", royalty: "5", list: "" });
  const [everyone, setEveryone] = useState(true);
  const [badge, setBadge] = useState(true);
  const [cats, setCats] = useState<CategoryDraft[]>([]);
  const [roll, setRoll] = useState(0);
  const [stage, setStage] = useState<{ at: number; of: number } | null>(null);
  const files = useRef<HTMLInputElement>(null);
  const target = useRef<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const holders = useMemo(() => [...new Set(f.list.split(/[\s,;]+/).filter(Boolean).map((a) => a.toLowerCase()))], [f.list]);
  const colours = useMemo(() => palette(cats).length, [cats]);
  const problems = useMemo(() => {
    const out = [
      textError(f.name, 1, LIMITS.colName, "Name"), textError(f.symbol, 1, LIMITS.symbol, "Symbol"), textError(f.description, 0, LIMITS.description, "Description"),
      !(Number(f.supply) >= 1 && Number(f.supply) <= LIMITS.supply && Number.isInteger(Number(f.supply))) && "Supply must be 1 to 10,000",
      !(Number(f.per) >= 1 && Number.isInteger(Number(f.per))) && "Per Nest must be at least 1",
      !(Number(f.royalty) >= 0 && Number(f.royalty) <= 10) && "Creator fee must be 0 to 10%",
      ethInputError(f.price, { allowZero: true }),
      holders.some((h) => !isAddress(h)) && "The list has something that is not an address",
      !everyone && !badge && !holders.length && "Nobody could mint: open a door",
      !cats.length && "Add your first layer of art",
      ...cats.map((c) => textError(c.name, 1, LIMITS.name, "Layer name") || (!c.traits.length && `"${c.name}" is empty`)),
      ...cats.flatMap((c) => c.traits.map((t) => textError(t.name, 1, LIMITS.name, `A trait in "${c.name}"`) || (!(t.weight >= 1 && t.weight <= LIMITS.weight && Number.isInteger(t.weight)) && `Chance of "${t.name}" must be a whole number above 0`))),
      colours > LIMITS.colours && `${colours} colours; the limit is ${LIMITS.colours}`,
    ];
    return [...new Set(out.filter((x): x is string => !!x))];
  }, [f, cats, colours, holders, everyone, badge]);

  const samples = useMemo(() => {
    const full = cats.filter((c) => c.traits.length);
    if (!full.length) return [];
    return Array.from({ length: 8 }, () => toUrl(full.map((c) => {
      let r = Math.random() * c.traits.reduce((s, t) => s + (t.weight || 0), 0);
      return (c.traits.find((t) => (r -= t.weight || 0) < 0) ?? c.traits[0]!).pixels;
    })));
  }, [cats, roll]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async (list: FileList | null) => {
    if (!list?.length) return;
    try {
      const traits = await Promise.all([...list].map(async (x) => ({
        id: uid(), weight: 10, pixels: await importImage(x),
        name: x.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").replace(/[^\x20-\x7e]|["\\]/g, "").slice(0, LIMITS.name) || "Trait",
      })));
      setCats((all) => all.map((c) => (c.id === target.current ? { ...c, traits: [...c.traits, ...traits].slice(0, LIMITS.traits) } : c)));
    } catch {
      tell("err", "Could not read an image", "Use PNG, GIF or WebP files.");
    }
  };
  const patch = (id: string, x: Partial<CategoryDraft>) => setCats((all) => all.map((c) => (c.id === id ? { ...c, ...x } : c)));

  const launch = async () => {
    if (!saved) return setDialog("open-nest");
    const art = encode(cats);
    const tree = holders.length ? StandardMerkleTree.of(holders.map((h) => [h]), ["address"]) : null;
    const config = {
      name: f.name, symbol: f.symbol, description: f.description, maxSupply: Number(f.supply), reserve: 0, perAccount: Number(f.per),
      royaltyBps: Math.round(Number(f.royalty) * 100), price: parseEthInput(f.price) ?? 0n, payout: saved.nest,
      schedule: { passRoot: (tree?.root ?? zeroHash) as Hex, passStart: tree ? 1 : 0, badgeStart: badge ? 1 : 0, publicStart: everyone ? 1 : 0 },
    };
    const made = await act({ title: `Create ${f.name}`, calls: [call(deployment!.qwaddle, qwaddleAbi, "createCollection", [config])], done: "Created. Now its art goes on chain." });
    if (!made) return;
    let address: Address | null = null;
    for (const l of made.logs) {
      try {
        const e = decodeEventLog({ abi: qwaddleAbi, data: l.data, topics: l.topics });
        if (e.eventName === "CollectionCreated") address = e.args.collection;
      } catch { /* another contract's event */ }
    }
    if (!address) return;
    const at = address;
    const calls = [call(at, collectionAbi, "setPalette", [art.palette]), ...art.categories.map((c) => call(at, collectionAbi, "addCategory", [c.name]))];
    const batches = [calls];
    let size = 0;
    art.categories.forEach((c, i) => {
      for (const t of c.traits) {
        size += t.layer.length / 2;
        if (size > CHUNK) { batches.push([]); size = t.layer.length / 2; }
        batches.at(-1)!.push(call(at, collectionAbi, "addTraits", [BigInt(i), [t.name], [t.weight], [t.layer]]));
      }
    });
    batches.at(-1)!.push(call(at, collectionAbi, "seal"));
    for (let i = 0; i < batches.length; i++) {
      setStage({ at: i + 1, of: batches.length });
      let ok = null;
      while (!ok) {
        ok = await act({ title: `Upload the art, ${i + 1} of ${batches.length}`, calls: batches[i]!, done: i + 1 === batches.length ? "Sealed. The art can never change." : undefined });
        if (!ok && !confirm("This part did not go through. Try it again? If you stop now, the collection stays unfinished and cannot open.")) return setStage(null);
      }
    }
    setStage(null);
    if (tree) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify(holders)], { type: "application/json" }));
      a.download = `${CHAIN_ID}-${at.toLowerCase()}.json`;
      a.click();
    }
    go(colLink(at));
  };

  return (
    <div className="page x-create">
      <header className="row loose x-create-head"><Qelvin pose="think" size={120} /><div className="stack tight"><Kicker tone="aurora">Launchpad</Kicker><h1 className="t-brand-xl x-title">Launch for your community</h1><p className="muted">Your token's holders mint first, every NFT starts quantum-protected, and you earn from each sale. Art is 32×32 pixels and lives on X Layer itself.</p></div></header>
      <div className="x-create-grid">
        <div className="stack loose">
          <section className="panel x-form" aria-labelledby="d">
            <h2 id="d" className="h-sm">1. Details</h2>
            <div className="x-two">
              <Field label="Name">{(id) => <Input id={id} value={f.name} onChange={set("name")} maxLength={48} />}</Field>
              <Field label="Symbol">{(id) => <Input id={id} value={f.symbol} onChange={(e) => setF({ ...f, symbol: e.target.value.toUpperCase() })} maxLength={12} />}</Field>
            </div>
            <Field label="Description">{(id) => <Textarea id={id} rows={3} value={f.description} onChange={set("description")} maxLength={500} />}</Field>
            <div className="x-two">
              <Field label="Supply">{(id) => <Input id={id} inputMode="numeric" value={f.supply} onChange={set("supply")} />}</Field>
              <Field label="Per Nest">{(id) => <Input id={id} inputMode="numeric" value={f.per} onChange={set("per")} />}</Field>
              <Field label="Price in OKB" hint="Qwaddle takes 2.5% of a paid mint">{(id) => <PriceInput id={id} inputMode="decimal" value={f.price} onChange={set("price")} />}</Field>
              <Field label="Your fee on every sale, %">{(id) => <Input id={id} inputMode="decimal" value={f.royalty} onChange={set("royalty")} />}</Field>
            </div>
          </section>
          <section className="panel x-form" aria-labelledby="w">
            <h2 id="w" className="h-sm">2. Who can mint</h2>
            <Checkbox checked={badge} onChange={setBadge}>Holders of X Layer's PQSBT and upgraded wallets</Checkbox>
            <Checkbox checked={everyone} onChange={setEveryone}>Everyone</Checkbox>
            <Field label="My list of addresses" hint={holders.length ? `${holders.length} addresses. One mint each.` : "Paste your token's holders, one per line. Optional."}>{(id, by) => <Textarea id={id} aria-describedby={by} rows={3} className="mono" value={f.list} onChange={set("list")} />}</Field>
            {!!holders.length && <p className="hint">Launching saves the list as a file. Send it to us so the site can find each holder's proof.</p>}
          </section>
          <section className="panel x-form" aria-labelledby="a">
            <h2 id="a" className="h-sm">3. Art, from back to front</h2>
            <input ref={files} type="file" accept="image/png,image/gif,image/webp" multiple hidden onChange={(e) => { void add(e.target.files); e.target.value = ""; }} />
            {cats.map((c, i) => (
              <div key={c.id} className="x-layer px-frame">
                <div className="row">
                  <Input aria-label="Layer name" value={c.name} onChange={(e) => patch(c.id, { name: e.target.value })} maxLength={32} />
                  <Button size="sm" icon="upload" onClick={() => { target.current = c.id; files.current?.click(); }}>Add images</Button>
                  <Button size="sm" variant="ghost" aria-label="Move back" disabled={!i} onClick={() => setCats((all) => { const n = [...all]; [n[i - 1], n[i]] = [n[i]!, n[i - 1]!]; return n; })}>↑</Button>
                  <Button size="sm" variant="danger-ghost" icon="trash" aria-label="Remove layer" onClick={() => setCats((all) => all.filter((x) => x.id !== c.id))} />
                </div>
                {!!c.traits.length && (
                  <ul className="x-traits">
                    {c.traits.map((t) => (
                      <li key={t.id}>
                        <img src={toUrl([t.pixels])} alt="" className="art" />
                        <input aria-label="Trait name" value={t.name} maxLength={32} onChange={(e) => patch(c.id, { traits: c.traits.map((x) => (x.id === t.id ? { ...x, name: e.target.value } : x)) })} />
                        <label className="small faint">Chance <input aria-label={`Chance of ${t.name}`} inputMode="numeric" value={t.weight || ""} onChange={(e) => patch(c.id, { traits: c.traits.map((x) => (x.id === t.id ? { ...x, weight: Number(e.target.value.replace(/\D/g, "")) } : x)) })} /></label>
                        <button type="button" aria-label={`Remove ${t.name}`} onClick={() => patch(c.id, { traits: c.traits.filter((x) => x.id !== t.id) })}><Icon name="x" size="sm" /></button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
            <Button icon="plus" disabled={cats.length >= LIMITS.categories} onClick={() => setCats((all) => [...all, { id: uid(), name: ["Background", "Body", "Eyes", "Hat"][all.length] ?? `Layer ${all.length + 1}`, traits: [] }])}>Add a layer</Button>
            {colours > LIMITS.colours && <Callout tone="danger" icon="alert">Your art uses {colours} colours; {LIMITS.colours} fit. <Button size="sm" onClick={() => setCats(reduceColours(cats))}>Merge the closest ones</Button></Callout>}
          </section>
        </div>
        <aside className="x-create-side">
          <div className="panel x-form">
            <SectionHead title="Preview" actions={<Button size="sm" variant="ghost" icon="refresh" disabled={!samples.length} onClick={() => setRoll(roll + 1)}>Shuffle</Button>} />
            <div className="x-samples">{samples.length ? samples.map((s, i) => <img key={i} src={s} alt="" className="art" />) : Array.from({ length: 8 }, (_, i) => <span key={i} className="art sk" />)}</div>
            {!!problems.length && <ul className="x-todo">{problems.slice(0, 5).map((p) => <li key={p}>{p}</li>)}</ul>}
            <Button variant="primary" block size="lg" disabled={!!saved && !!problems.length} loading={!!busy || !!stage} onClick={() => void launch()}>{stage ? `Uploading ${stage.at} of ${stage.of}` : saved ? "Launch on X Layer" : "Open a Nest to launch"}</Button>
            <p className="hint">Your Nest is the creator. Supply, price and art can never change after launch; doors can.</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
