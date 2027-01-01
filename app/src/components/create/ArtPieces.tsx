import { memo, useEffect, useRef, useState, type DragEvent } from "react";
import { applyCsv, BadImage, fit, makePiece, MAX_PIECES, natural, plain, QUALITY, type PieceDraft, type Quality } from "../../lib/pieces";
import { Button } from "../Button";
import { Checkbox, Field, Input } from "../Form";
import { Icon } from "../Icon";
import { int } from "../kit";
import { Modal } from "../Overlay";
import { Callout, Progress, Seg } from "../parts";

interface Props {
  pieces: PieceDraft[];
  quality: Quality;
  shuffled: boolean;
  /** The upload has begun: nothing may change any more. */
  locked: boolean;
  /** Pictures are still being prepared. */
  onWork: (busy: boolean) => void;
  onChange: (f: (all: PieceDraft[]) => PieceDraft[]) => void;
  onQuality: (q: Quality) => void;
  onShuffled: (v: boolean) => void;
}
const SHOWN = 60;

/** Files dropped as a folder arrive as entries; this walks into them. */
async function filesOf(e: DragEvent): Promise<File[]> {
  const entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry?.()).filter((x): x is FileSystemEntry => !!x);
  if (!entries.length) return [...e.dataTransfer.files];
  const out: File[] = [];
  const walk = async (x: FileSystemEntry): Promise<void> => {
    if (x.isFile) return void out.push(await new Promise<File>((yes, no) => (x as FileSystemFileEntry).file(yes, no)));
    const reader = (x as FileSystemDirectoryEntry).createReader();
    for (;;) {
      const some = await new Promise<FileSystemEntry[]>((yes, no) => reader.readEntries(yes, no));
      if (!some.length) return;
      for (const s of some) await walk(s);
    }
  };
  for (const x of entries) await walk(x);
  return out;
}

export function ArtPieces({ pieces, quality, shuffled, locked, onWork, onChange, onQuality, onShuffled }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [work, setWork] = useState<{ at: number; of: number } | null>(null);
  useEffect(() => onWork(!!work), [!!work]); // eslint-disable-line react-hooks/exhaustive-deps
  const [notes, setNotes] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [shown, setShown] = useState(SHOWN);

  const add = async (files: File[]) => {
    if (locked || work) return;
    const csv = files.filter((f) => /\.csv$/i.test(f.name));
    const pics = files.filter((f) => !/\.csv$/i.test(f.name) && !f.name.startsWith(".")).sort((a, b) => natural(a.name, b.name));
    const said: string[] = [];
    const seen = new Set(pieces.map((p) => p.hash));
    const fresh: PieceDraft[] = [];
    const bad: string[] = [];
    let twice = 0;
    for (const [i, f] of pics.entries()) {
      setWork({ at: i, of: pics.length });
      if (pieces.length + fresh.length >= MAX_PIECES) { said.push(`A collection has at most ${int(MAX_PIECES)} images; the rest were left out.`); break; }
      try {
        const p = await makePiece(f, quality);
        if (seen.has(p.hash)) { twice++; continue; }
        seen.add(p.hash);
        fresh.push(p);
      } catch {
        bad.push(f.name);
      }
    }
    if (fresh.length) said.push(`${int(fresh.length)} ${fresh.length === 1 ? "image" : "images"} added.`);
    if (bad.length) said.push(`Left out ${bad.length} ${bad.length === 1 ? "file" : "files"}: ${bad.slice(0, 5).join(", ")}${bad.length > 5 ? ` and ${bad.length - 5} more` : ""}. Use PNG, JPG, GIF or WebP.`);
    if (twice) said.push(`${twice} ${twice === 1 ? "image was" : "images were"} already there. To sell one image many times, set its number of copies.`);
    let all = [...pieces, ...fresh];
    for (const c of csv) {
      const r = applyCsv(all, await c.text());
      all = r.pieces;
      said.push(`${c.name}: ${int(r.matched)} images named.${r.missing.length ? ` No image for ${r.missing.slice(0, 3).join(", ")}${r.missing.length > 3 ? ` and ${r.missing.length - 3} more` : ""}.` : ""}`);
    }
    onChange(() => all);
    setNotes(said);
    setWork(null);
  };
  const requality = async (q: Quality) => {
    if (locked || work) return;
    onQuality(q);
    const done = new Map<string, Partial<PieceDraft>>();
    for (const [i, p] of pieces.entries()) {
      setWork({ at: i, of: pieces.length });
      done.set(p.id, await fit(p.source, q).catch(() => ({})));
    }
    onChange((all) => all.map((p) => ({ ...p, ...done.get(p.id) })));
    setWork(null);
  };
  const patch = (id: string, x: Partial<PieceDraft>) => onChange((all) => all.map((p) => (p.id === id ? { ...p, ...x } : p)));
  const editing = pieces.find((p) => p.id === open);
  const kb = pieces.reduce((s, p) => s + p.image.length, 0) / 1000;

  return (
    <div className="stack loose">
      <div className={`x-drop ${over ? "over" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void filesOf(e).then(add); }}>
        <Icon name="upload" />
        <b>{pieces.length ? "Drop more here" : "Drop your images or a whole folder here"}</b>
        <span className="muted small">PNG, JPG, GIF or WebP, any size. Add a CSV for names and traits.</span>
        <Button variant={pieces.length ? "secondary" : "primary"} disabled={!!work} onClick={() => input.current?.click()}>Choose files</Button>
        <input ref={input} type="file" multiple hidden accept="image/png,image/jpeg,image/gif,image/webp,image/avif,.csv" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; void add(f); }} />
      </div>
      {work && <div role="status"><Progress value={work.at} max={work.of} label="Preparing" /><p className="hint">Preparing {int(work.at + 1)} of {int(work.of)}</p></div>}
      {notes.length > 0 && <Callout tone={notes.some((n) => n.startsWith("Left out")) ? "danger" : undefined} icon="info">{notes.map((n) => <div key={n}>{n}</div>)}</Callout>}
      {pieces.length > 0 && (
        <>
          <div className="row between wrap-row">
            <span className="small"><b className="num">{int(pieces.length)}</b> images, <span className="num">{kb < 1000 ? `${Math.ceil(kb)} KB` : `${(kb / 1000).toFixed(1)} MB`}</span></span>
            <Seg label="Picture quality" size="sm" value={quality} onChange={(q) => void requality(q)} options={(Object.keys(QUALITY) as Quality[]).map((q) => ({ value: q, label: QUALITY[q].label }))} />
          </div>
          <p className="hint">{QUALITY[quality].hint}</p>
          <ul className="x-pieces">{pieces.slice(0, shown).map((p, i) => <Tile key={p.id} p={p} n={i + 1} onOpen={setOpen} />)}</ul>
          {pieces.length > shown && <div><Button size="sm" onClick={() => setShown(shown + 240)}>Show more</Button></div>}
          {pieces.length > 1 && <Checkbox checked={shuffled} onChange={onShuffled}>Hand them out in random order, so nobody can pick the best ones</Checkbox>}
        </>
      )}
      {editing && <Edit key={editing.id} p={editing} close={() => setOpen(null)} onChange={(x) => patch(editing.id, x)} onRemove={() => { setOpen(null); onChange((all) => all.filter((p) => p.id !== editing.id)); }} />}
    </div>
  );
}

function useUrl(p: PieceDraft) {
  const [url, set] = useState<string>();
  useEffect(() => {
    const u = URL.createObjectURL(new Blob([p.image as BlobPart], { type: p.type }));
    set(u);
    return () => URL.revokeObjectURL(u);
  }, [p.image, p.type]);
  return url;
}

const Tile = memo(function Tile({ p, n, onOpen }: { p: PieceDraft; n: number; onOpen: (id: string) => void }) {
  const url = useUrl(p);
  return (
    <li>
      <button type="button" onClick={() => onOpen(p.id)} aria-label={`Edit ${p.name || `image ${n}`}`}>
        {url && <img src={url} alt="" className="art smooth" />}
        <span className="truncate">{p.name || `#${n}`}</span>
        {(p.copies > 1 || p.note) && <small className="truncate">{p.copies > 1 ? `${int(p.copies)} copies` : p.note}</small>}
      </button>
    </li>
  );
});

function Edit({ p, close, onChange, onRemove }: { p: PieceDraft; close: () => void; onChange: (x: Partial<PieceDraft>) => void; onRemove: () => void }) {
  const url = useUrl(p);
  const [copies, setCopies] = useState(String(p.copies));
  const trait = (i: number, x: Partial<{ name: string; value: string }>) => onChange({ traits: p.traits.map((t, k) => (k === i ? { ...t, ...x } : t)) });
  return (
    <Modal open onClose={close} title={p.name || p.file} footer={<><Button variant="danger-ghost" icon="trash" onClick={onRemove}>Remove</Button><Button variant="primary" onClick={close}>Done</Button></>}>
      <div className="stack loose">
        {url && <img src={url} alt="" className="art smooth x-edit-art" />}
        {p.note && <p className="hint">{p.note}</p>}
        <Field label="Name" hint="Empty: collection name and number">{(id, by) => <Input id={id} aria-describedby={by} value={p.name} maxLength={64} onChange={(e) => onChange({ name: plain(e.target.value, 64) + (e.target.value.endsWith(" ") ? " " : "") })} onBlur={() => onChange({ name: p.name.trim() })} />}</Field>
        <Field label="Copies" hint="How many NFTs show this image">{(id, by) => <Input id={id} aria-describedby={by} inputMode="numeric" value={copies} onChange={(e) => { const v = e.target.value.replace(/\D/g, "").slice(0, 5); setCopies(v); if (Number(v) >= 1) onChange({ copies: Number(v) }); }} onBlur={() => setCopies(String(p.copies))} />}</Field>
        <div className="stack tight">
          <span className="x-label">Traits</span>
          {p.traits.map((t, i) => (
            <div key={i} className="x-trait-row">
              <Input aria-label="Trait" placeholder="Eyes" value={t.name} maxLength={32} onChange={(e) => trait(i, { name: e.target.value })} />
              <Input aria-label="Value" placeholder="Blue" value={t.value} maxLength={64} onChange={(e) => trait(i, { value: e.target.value })} />
              <Button variant="ghost" icon="x" aria-label="Remove trait" onClick={() => onChange({ traits: p.traits.filter((_, k) => k !== i) })} />
            </div>
          ))}
          {p.traits.length < 24 && <div><Button size="sm" icon="plus" onClick={() => onChange({ traits: [...p.traits, { name: "", value: "" }] })}>Add a trait</Button></div>}
        </div>
      </div>
    </Modal>
  );
}
