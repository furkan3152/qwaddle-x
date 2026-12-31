import { qwaddleAbi } from "@qwaddle/nest/abi";
import { useEffect, useMemo, useRef, useState } from "react";
import { decodeEventLog, zeroHash, type Address, type Hex } from "viem";
import { ArtLayers } from "../components/create/ArtLayers";
import { ArtPieces } from "../components/create/ArtPieces";
import { ArtRemote } from "../components/create/ArtRemote";
import { TopUp } from "../components/create/TopUp";
import { Button } from "../components/Button";
import { Field, Input, Textarea } from "../components/Form";
import { Icon, type IconName } from "../components/Icon";
import { colLink, int, okb } from "../components/kit";
import { Callout, Kicker, Progress, Skeleton } from "../components/parts";
import { Qelvin } from "../components/Qelvin";
import { SaleForm } from "../components/SaleForm";
import { explain, reader } from "../lib/chain";
import { CHAIN_ID } from "../lib/config";
import { dropDraft, loadDraft, saveDraft } from "../lib/drafts";
import { createCall, gasFor, plan, progressOf, type ArtDraft } from "../lib/launch";
import { listProblems, NEW_SALE, parseList, saleProblems, termsOf, type Sale } from "../lib/sale";
import { artProblems, combinations, LIMITS, plainNote, samples, textError } from "../lib/studio";
import type { Quality } from "../lib/pieces";
import { go } from "../router";
import { useApp } from "../state";

export interface Draft {
  art: ArtDraft | null;
  quality: Quality;
  shuffled: boolean;
  name: string;
  symbol: string;
  description: string;
  link: string;
  supply: string;
  reserve: string;
  royalty: string;
  sale: Sale;
  /** Set once it exists on chain. From then on only the upload is left. */
  address: Address | null;
}
const EMPTY: Draft = { art: null, quality: "small", shuffled: true, name: "", symbol: "", description: "", link: "", supply: "333", reserve: "0", royalty: "5", sale: NEW_SALE, address: null };
const KEY = `collection:${CHAIN_ID}`;

const WAYS: { kind: ArtDraft["kind"]; icon: IconName; title: string; text: string }[] = [
  { kind: "gallery", icon: "upload", title: "I have finished images", text: "Drop them in. Each becomes an NFT, or one image becomes a whole edition." },
  { kind: "layers", icon: "layers", title: "Mix pixel layers", text: "Upload backgrounds, bodies, hats. Every mint gets its own mix, 32×32 pixels." },
  { kind: "remote", icon: "ext", title: "It is already on IPFS", text: "Paste the address of your metadata folder." },
];
const blankArt = (kind: ArtDraft["kind"]): ArtDraft => (kind === "gallery" ? { kind, pieces: [] } : kind === "layers" ? { kind, categories: [] } : { kind, base: "", suffix: ".json" });
/** "Pixel Frogs" becomes PIXELF. */
const symbolFrom = (name: string) => name.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);

export function CreatePage() {
  const { act, openNest, saved, nest, deployment, busy, refresh } = useApp();
  const [d, setD] = useState<Draft | null>(null);
  const [kept, setKept] = useState(true);
  const [stage, setStage] = useState<{ at: number; of: number } | null>(null);
  const [stopped, setStopped] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const live = useRef<Draft | null>(null);
  live.current = d;

  useEffect(() => { void loadDraft<Draft>(KEY).then((x) => setD(x ? { ...EMPTY, ...x, sale: { ...NEW_SALE, ...x.sale } } : EMPTY)); }, []);
  useEffect(() => {
    if (!d || d === EMPTY) return;
    const t = window.setTimeout(() => void saveDraft(KEY, d).then(setKept), 600);
    return () => window.clearTimeout(t);
  }, [d]);
  // Leaving in the middle of an upload is safe, but better on purpose.
  useEffect(() => {
    if (!stage) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [stage]);

  const holders = useMemo(() => parseList(d?.sale.holders ? d.sale.list : ""), [d?.sale.list, d?.sale.holders]);
  const supply = d?.art?.kind === "gallery" ? d.art.pieces.reduce((s, p) => s + p.copies, 0) : Number(d?.supply);
  const problems = useMemo(() => {
    if (!d?.art) return [];
    const reserve = Number(d.reserve || 0);
    return [
      ...artProblems(d.art),
      textError(d.name, 1, LIMITS.colName, "Name"), textError(d.symbol, 1, LIMITS.symbol, "Symbol"), textError(d.description, 0, LIMITS.description, "Description"),
      d.link && !/^https:\/\/\S{4,190}$/.test(d.link) && "The link must start with https://",
      !(Number.isInteger(supply) && supply >= 1 && supply <= LIMITS.supply) && (d.art.kind !== "gallery" || supply > 0) && `A collection has 1 to ${int(LIMITS.supply)} NFTs`,
      !(Number.isInteger(reserve) && reserve >= 0 && reserve * 10 <= supply) && `You can keep at most ${int(Math.floor(supply / 10) || 0)} for yourself: one in ten`,
      !(Number(d.royalty) >= 0 && Number(d.royalty) <= 10) && "Your share of later sales must be 0 to 10%",
      ...saleProblems(d.sale), ...listProblems(holders),
    ].filter((x): x is string => !!x);
  }, [d, holders, supply]);

  // What the upload will cost, once there is something to upload.
  const [cost, setCost] = useState<{ wei: bigint; steps: number } | null>(null);
  useEffect(() => {
    if (!d?.art || !deployment || artProblems(d.art).length) return setCost(null);
    let on = true;
    const t = window.setTimeout(async () => {
      try {
        const at = d.address ?? deployment.qwaddle;
        const done = d.address ? await progressOf(d.address, d.art!.kind) : undefined;
        const steps = await plan(at, d.art!, holders.addresses, done);
        const gas = gasFor(steps, d.art!.kind === "gallery" ? d.art!.pieces.length : 0);
        const wei = (gas * (await reader.getGasPrice()) * 27n) / 20n;
        if (on) setCost({ wei, steps: steps.length + (d.address ? 0 : 1) });
      } catch { if (on) setCost(null); }
    }, 400);
    return () => { on = false; window.clearTimeout(t); };
  }, [d?.art, d?.address, holders, deployment]);

  if (!d) return <div className="page"><Skeleton h={320} /></div>;
  const patch = (x: Partial<Draft>) => setD((old) => ({ ...old!, ...x }));
  const missing = cost && nest && nest.balance < cost.wei ? cost.wei - nest.balance : 0n;
  const clean = d.name || d.art ? plainNote(d.name + d.description) : null;

  const launch = async () => {
    setTried(true);
    setStopped(null);
    if (problems.length || !d.art || !deployment) return;
    const me = await openNest();
    if (!me) return;
    setStage({ at: 0, of: cost?.steps ?? 1 });
    try {
      let at = d.address;
      if (!at) {
        const { StandardMerkleTree } = await import("@openzeppelin/merkle-tree");
        const root = holders.addresses.length ? (StandardMerkleTree.of(holders.addresses.map((h) => [h]), ["address"]).root as Hex) : zeroHash;
        const made = await act({
          title: `Create ${d.name}`, done: "Created. Now its art goes on X Layer.",
          calls: [createCall(deployment.qwaddle, {
            name: d.name, symbol: d.symbol, description: d.description, link: d.link, art: { layers: 0, gallery: 1, remote: 2 }[d.art.kind],
            shuffled: d.art.kind !== "layers" && d.shuffled, maxSupply: supply, reserve: Number(d.reserve || 0), royaltyBps: Math.round(Number(d.royalty) * 100),
            payout: me.nest, terms: termsOf(d.sale, root),
          })],
        });
        if (!made) return setStopped("Nothing was created yet. Your draft is safe.");
        for (const l of made.logs) {
          try {
            const e = decodeEventLog({ abi: qwaddleAbi, data: l.data, topics: l.topics });
            if (e.eventName === "CollectionCreated") at = e.args.collection;
          } catch { /* another contract's event */ }
        }
        if (!at) throw new Error("The new collection could not be found in the transaction");
        patch({ address: at });
        await saveDraft(KEY, { ...live.current!, address: at });
      }
      const steps = await plan(at, d.art, holders.addresses, await progressOf(at, d.art.kind));
      const before = d.address ? 0 : 1;
      for (const [i, calls] of steps.entries()) {
        setStage({ at: i + before, of: steps.length + before });
        const ok = await act({ title: `Upload ${i + 1} of ${steps.length}`, calls, done: i + 1 === steps.length ? "Sealed. The art can never change." : undefined });
        if (!ok) return setStopped("The upload stopped. What is already on X Layer stays there; continue whenever you like.");
      }
      await dropDraft(KEY);
      setD(EMPTY);
      go(colLink(at));
    } catch (e) {
      setStopped(explain(e));
    } finally {
      setStage(null);
      refresh();
    }
  };
  const startOver = async () => {
    if (!confirm(d.address ? "Leave this collection unfinished and start a new one? Nobody can mint from the unfinished one." : "Clear this draft?")) return;
    await dropDraft(KEY);
    setD(EMPTY);
    setTried(false);
    setStopped(null);
  };

  return (
    <div className="page x-create">
      <header className="row loose x-create-head">
        <Qelvin pose="think" size={120} />
        <div className="stack tight">
          <Kicker tone="aurora">Launchpad</Kicker>
          <h1 className="t-brand-xl x-title">Launch a collection</h1>
          <p className="muted">Drop your art, name it, choose who can mint. Every NFT starts quantum-protected, and the art lives on X Layer itself.</p>
        </div>
      </header>

      {!d.art ? (
        <div className="x-ways">
          {WAYS.map((w) => (
            <button key={w.kind} type="button" className="panel x-method" onClick={() => patch({ art: blankArt(w.kind) })}>
              <Icon name={w.icon} /><b>{w.title}</b><span className="muted small">{w.text}</span><span className="btn secondary sm">Start</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="x-create-grid">
          <fieldset className="stack loose x-fields" disabled={!!d.address || !!stage}>
            <section className="panel x-form" aria-labelledby="art">
              <div className="row between wrap-row"><h2 id="art" className="h-sm">1. Art</h2>{!d.address && <Button size="sm" variant="ghost" onClick={() => void startOver()}>Start over</Button>}</div>
              {d.art.kind === "gallery" && <ArtPieces pieces={d.art.pieces} quality={d.quality} shuffled={d.shuffled} onQuality={(quality) => patch({ quality })} onShuffled={(shuffled) => patch({ shuffled })}
                onChange={(f) => setD((old) => (old?.art?.kind === "gallery" ? { ...old, art: { kind: "gallery", pieces: f(old.art.pieces) } } : old))} />}
              {d.art.kind === "layers" && <ArtLayers categories={d.art.categories} onChange={(f) => setD((old) => (old?.art?.kind === "layers" ? { ...old, art: { kind: "layers", categories: f(old.art.categories) } } : old))} />}
              {d.art.kind === "remote" && <ArtRemote art={d.art} shuffled={d.shuffled} onShuffled={(shuffled) => patch({ shuffled })} onChange={(art) => patch({ art })} />}
            </section>
            <section className="panel x-form" aria-labelledby="det">
              <h2 id="det" className="h-sm">2. Details</h2>
              <div className="x-two">
                <Field label="Name">{(id) => <Input id={id} value={d.name} maxLength={48} onChange={(e) => patch({ name: e.target.value, ...(d.symbol === symbolFrom(d.name) ? { symbol: symbolFrom(e.target.value) } : {}) })} />}</Field>
                <Field label="Symbol" hint="A short code wallets show">{(id, by) => <Input id={id} aria-describedby={by} value={d.symbol} maxLength={12} onChange={(e) => patch({ symbol: e.target.value.toUpperCase() })} />}</Field>
              </div>
              <Field label="Description" error={clean}>{(id) => <Textarea id={id} rows={3} value={d.description} maxLength={1000} onChange={(e) => patch({ description: e.target.value })} />}</Field>
              <Field label="Website or community" hint="Optional">{(id, by) => <Input id={id} aria-describedby={by} placeholder="https://" value={d.link} onChange={(e) => patch({ link: e.target.value.trim() })} />}</Field>
              <div className="x-two">
                {d.art.kind === "gallery" ? <div className="field"><span className="x-label">How many NFTs</span><p className="x-fixed num">{int(supply)}</p></div>
                  : <Field label="How many NFTs" hint={d.art.kind === "layers" && d.art.categories.length ? `Your layers make ${int(combinations(d.art.categories))} different mixes` : undefined}>{(id, by) => <Input id={id} aria-describedby={by} inputMode="numeric" value={d.supply} onChange={(e) => patch({ supply: e.target.value.replace(/\D/g, "") })} />}</Field>}
                <Field label="Keep for yourself" hint="Free, at most one in ten">{(id, by) => <Input id={id} aria-describedby={by} inputMode="numeric" value={d.reserve} onChange={(e) => patch({ reserve: e.target.value.replace(/\D/g, "") })} />}</Field>
              </div>
              <Field label="Your share of every later sale" hint="0 to 10%. Buyers see it.">{(id, by) => <Input id={id} aria-describedby={by} inputMode="decimal" suffix="%" value={d.royalty} onChange={(e) => patch({ royalty: e.target.value.replace(",", ".") })} />}</Field>
            </section>
            <section className="panel x-form" aria-labelledby="who">
              <h2 id="who" className="h-sm">3. Price and who can mint</h2>
              <SaleForm sale={d.sale} onChange={(sale) => patch({ sale })} holders={holders} />
              <p className="hint">You can change all of this later.</p>
            </section>
          </fieldset>

          <aside className="x-create-side">
            <div className="panel x-form" aria-label="Preview and launch">
              <Preview art={d.art} />
              <div><b className="h-md">{d.name || "Your collection"}</b><p className="muted small num">{int(supply || 0)} NFTs · {Number(d.sale.price) ? `${d.sale.price} OKB` : "free mint"}</p></div>
              {stage ? (
                <div className="stack tight" role="status"><Progress value={stage.at} max={stage.of} label="Upload" /><p className="small">Step {stage.at + 1} of {stage.of}. Keep this page open; if it closes, you continue from here.</p></div>
              ) : (
                <>
                  {cost && <p className="small">Putting it on X Layer costs about <b className="num">{okb(cost.wei, 5)} OKB</b>, in {cost.steps} {cost.steps === 1 ? "step" : "steps"}. Your Nest pays; there is nothing to confirm one by one.</p>}
                  {cost && saved && missing > 0n && <TopUp nest={saved.nest} missing={missing} />}
                  {(tried || d.address) && problems.length > 0 && <ul className="x-todo" role="alert">{problems.slice(0, 5).map((p) => <li key={p}>{p}</li>)}</ul>}
                  {stopped && <Callout tone="danger" icon="alert">{stopped}</Callout>}
                </>
              )}
              <Button variant="primary" block size="lg" loading={!!busy || !!stage} onClick={() => void launch()}>{d.address ? "Continue the upload" : "Launch on X Layer"}</Button>
              {d.address && !stage && <Button size="sm" variant="ghost" onClick={() => void startOver()}>Give up on this one</Button>}
              <p className="hint">{kept ? "Your draft is saved on this device." : "This browser does not let us save your draft. Keep the page open."} After launch the art can never change and the supply can only shrink.</p>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}

function Preview({ art }: { art: ArtDraft }) {
  const [roll, setRoll] = useState(0);
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    if (art.kind === "layers") return setUrls(samples(art.categories, 8));
    if (art.kind === "remote") return setUrls([]);
    const from = art.pieces.length > 8 ? (roll * 8) % art.pieces.length : 0;
    const made = Array.from({ length: Math.min(8, art.pieces.length) }, (_, i) => art.pieces[(from + i) % art.pieces.length]!).map((p) => URL.createObjectURL(new Blob([p.image as BlobPart], { type: p.type })));
    setUrls(made);
    return () => made.forEach((u) => URL.revokeObjectURL(u));
  }, [art, roll]);
  if (art.kind === "remote") return null;
  return (
    <div className="stack tight">
      <div className="x-samples">{urls.length ? urls.map((u, i) => <img key={i} src={u} alt="" className={`art ${art.kind === "gallery" ? "smooth" : ""}`} />) : Array.from({ length: 8 }, (_, i) => <span key={i} className="art x-hole" />)}</div>
      {urls.length === 8 && <div><Button size="sm" variant="ghost" icon="refresh" onClick={() => setRoll(roll + 1)}>Show others</Button></div>}
    </div>
  );
}
