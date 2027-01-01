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
import { Modal } from "../components/Overlay";
import { Callout, Kicker, Progress, Skeleton } from "../components/parts";
import { Qelvin } from "../components/Qelvin";
import { SaleForm } from "../components/SaleForm";
import { explain, reader, holds } from "../lib/chain";
import { CHAIN_ID } from "../lib/config";
import { dropDraft, loadDraft, saveDraft } from "../lib/drafts";
import { collection, nestInfo, unfinished } from "../lib/data";
import { createCall, gasFor, plan, progressOf, type ArtDraft } from "../lib/launch";
import { listProblems, NEW_SALE, parseList, saleProblems, termsOf, type Sale } from "../lib/sale";
import { artProblems, combinations, LIMITS, linkError, plainNote, samples, textError } from "../lib/studio";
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
  const { act, tell, openNest, saved, nest, deployment, busy, refresh } = useApp();
  const [d, setD] = useState<Draft | null>(null);
  const [kept, setKept] = useState(true);
  const [stage, setStage] = useState<{ at: number; of: number } | null>(null);
  const [stopped, setStopped] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [sure, setSure] = useState(false);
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
      !d.name.trim() ? "Give it a name" : textError(d.name, 1, LIMITS.colName, "Name"), d.name.trim() && textError(d.symbol, 1, LIMITS.symbol, "Symbol"), textError(d.description, 0, LIMITS.description, "Description"),
      linkError(d.link),
      !(Number.isInteger(supply) && supply >= 1 && supply <= LIMITS.supply) && (d.art.kind !== "gallery" || supply > 0) && `A collection has 1 to ${int(LIMITS.supply)} NFTs`,
      !(Number.isInteger(reserve) && reserve >= 0 && reserve * 10 <= supply) && `You can keep at most ${int(Math.floor(supply / 10) || 0)} for yourself: one in ten`,
      !(Number(d.royalty) >= 0 && Number(d.royalty) <= 10) && "Your share of later sales must be 0 to 10%",
      ...saleProblems(d.sale), ...listProblems(holders),
    ].filter((x): x is string => typeof x === "string" && !!x);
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
  // Once the upload has begun the art must stay what it was, or the collection could never be sealed.
  const fixed = !!d.address || !!stage;
  const patchArt = (f: (art: ArtDraft) => ArtDraft) => setD((old) => (old?.art && !old.address && !fixed ? { ...old, art: f(old.art) } : old));
  const missing = cost && nest && nest.balance < cost.wei ? cost.wei - nest.balance : 0n;
  const clean = d.name || d.art ? plainNote(d.name + d.description) : null;

  /** Checks the form, and shows once more what is about to become permanent. */
  const review = async () => {
    setTried(true);
    setStopped(null);
    if (!problems.length) {
      if (saved && cost && missing > 0n && !(await holds(saved.nest, cost.wei))) return setStopped("Everything is ready. Send your Nest the OKB shown above, then press Launch again.");
      return d.address ? void launch() : setSure(true);
    }
    if (!d.name.trim()) {
      const field = document.getElementById("collection-name");
      field?.scrollIntoView({ block: "center", behavior: "smooth" });
      field?.querySelector("input")?.focus({ preventScroll: true });
    }
  };
  const launch = async () => {
    setSure(false);
    if (!d.art || !deployment) return;
    const me = await openNest();
    if (!me) return;
    if (cost && !(await holds(me.nest, cost.wei))) {
      refresh();
      return setStopped("Your Nest is ready. Send it the OKB shown above, then press Launch again.");
    }
    setStage({ at: 0, of: cost?.steps ?? 1 });
    try {
      let at = d.address ?? (await unfinished(me.nest, d.name));
      const resumed = !!at;
      if (at) {
        const there = await collection(at);
        if (there?.maxSupply !== supply) throw new Error(`An unfinished collection of yours with this name is made for ${int(there?.maxSupply ?? 0)} NFTs, not ${int(supply)}. Bring its art back, or choose another name.`);
        patch({ address: at });
      } else {
        const { StandardMerkleTree } = await import("@openzeppelin/merkle-tree");
        const root = holders.addresses.length ? (StandardMerkleTree.of(holders.addresses.map((h) => [h]), ["address"]).root as Hex) : zeroHash;
        const made = await act({
          title: `Create ${d.name}`, quiet: true,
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
      // The nonce first: if an earlier step lands while we look, ours is refused instead of repeated.
      const nonce = (await nestInfo(me.nest, { main: me.firstMain, recovery: me.firstRecovery })).nonce;
      const steps = await plan(at, d.art, holders.addresses, await progressOf(at, d.art.kind));
      const before = resumed ? 0 : 1;
      for (const [i, calls] of steps.entries()) {
        setStage({ at: i + before, of: steps.length + before });
        const ok = await act({ title: `Upload ${i + 1} of ${steps.length}`, calls, nonce: nonce + BigInt(i), quiet: true });
        if (!ok) return setStopped("The upload stopped. What is already on X Layer stays there; continue whenever you like.");
      }
      await dropDraft(KEY);
      setD(EMPTY);
      tell("ok", `${d.name} is live`, "Its art is sealed and can never change.");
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
          <fieldset className="stack loose x-fields" disabled={fixed}>
            <section className="panel x-form" aria-labelledby="art">
              <div className="row between wrap-row"><h2 id="art" className="h-sm">1. Art</h2>{!d.address && <Button size="sm" variant="ghost" onClick={() => void startOver()}>Start over</Button>}</div>
              {d.art.kind === "gallery" && <ArtPieces pieces={d.art.pieces} quality={d.quality} shuffled={d.shuffled} onQuality={(quality) => patch({ quality })} onShuffled={(shuffled) => patch({ shuffled })}
                locked={fixed} onWork={setPreparing} onChange={(f) => patchArt((art) => (art.kind === "gallery" ? { kind: "gallery", pieces: f(art.pieces) } : art))} />}
              {d.art.kind === "layers" && <ArtLayers categories={d.art.categories} onChange={(f) => patchArt((art) => (art.kind === "layers" ? { kind: "layers", categories: f(art.categories) } : art))} />}
              {d.art.kind === "remote" && <ArtRemote art={d.art} shuffled={d.shuffled} onShuffled={(shuffled) => patch({ shuffled })} onChange={(art) => patchArt(() => art)} />}
            </section>
            <section className="panel x-form" aria-labelledby="det">
              <h2 id="det" className="h-sm">2. Details</h2>
              <div className="x-two">
                <div id="collection-name"><Field label="Name" error={tried && !d.name.trim() ? "Give it a name" : null}>{(id) => <Input id={id} value={d.name} maxLength={48} onChange={(e) => patch({ name: e.target.value, ...(d.symbol === symbolFrom(d.name) ? { symbol: symbolFrom(e.target.value) } : {}) })} />}</Field></div>
                <Field label="Symbol" hint="Short code shown in wallets. We fill it from the name.">{(id, by) => <Input id={id} aria-describedby={by} value={d.symbol} maxLength={12} onChange={(e) => patch({ symbol: e.target.value.toUpperCase() })} />}</Field>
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
                  {cost && <p className="small">Launching costs about <b className="num">{okb(cost.wei, 5)} OKB</b>. {saved ? "Your Nest pays; there is nothing to confirm one by one." : "You open a Nest first, which takes a minute, and send the OKB to it."}</p>}

                  {cost && saved && missing > 0n && <TopUp nest={saved.nest} missing={missing} />}
                  {(tried || d.address) && problems.length > 0 && <ul className="x-todo" role="alert">{problems.slice(0, 5).map((p) => <li key={p}>{p}</li>)}</ul>}
                  {stopped && <Callout tone="danger" icon="alert">{stopped}</Callout>}
                </>
              )}
              <Button variant="primary" block size="lg" disabled={preparing} loading={!!busy || !!stage} onClick={review}>{d.address ? "Continue the upload" : "Launch on X Layer"}</Button>
              {d.address && !stage && <Button size="sm" variant="ghost" onClick={() => void startOver()}>Give up on this one</Button>}
              <p className="hint">{kept ? "Your draft is saved on this device." : "This browser does not let us save your draft. Keep the page open."} After launch the art can never change and the supply can only shrink.</p>
            </div>
          </aside>
        </div>
      )}
      <Modal open={sure} onClose={() => setSure(false)} title="Ready to launch?" footer={<><Button onClick={() => setSure(false)}>Go back</Button><Button variant="primary" onClick={() => void launch()}>Launch now</Button></>}>
        {d.art && (
          <div className="stack loose">
            <Preview art={d.art} />
            <div>
              <b className="h-md">{d.name}</b>
              <p>{int(supply)} NFTs, {Number(d.sale.price) ? `${d.sale.price} OKB each` : "free"}, {d.sale.perAccount} per person. {d.sale.everyone ? (d.sale.publicAt ? `Everyone can mint from ${new Date(d.sale.publicAt).toLocaleString("en-GB")}.` : "Everyone can mint at once.") : "Only the groups you chose can mint."}</p>
            </div>
            <Callout icon="info"><b>The images can never be changed after this.</b> You can still change the price, the dates and the page.</Callout>
          </div>
        )}
      </Modal>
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
