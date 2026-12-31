import { useState } from "react";
import { remoteMetadata, viaGateway } from "../../lib/books";
import type { ArtDraft } from "../../lib/launch";
import { Button } from "../Button";
import { Checkbox, Field, Input } from "../Form";
import { Callout } from "../parts";

type Remote = Extract<ArtDraft, { kind: "remote" }>;

export function ArtRemote({ art, onChange, shuffled, onShuffled }: { art: Remote; onChange: (a: Remote) => void; shuffled: boolean; onShuffled: (v: boolean) => void }) {
  const [look, setLook] = useState<{ name: string; image: string } | string | null>(null);
  const [busy, setBusy] = useState(false);
  const test = async () => {
    setBusy(true);
    setLook(null);
    try {
      const m = await remoteMetadata(`${art.base}1${art.suffix}`);
      setLook(m.image ? { name: m.name ?? "#1", image: viaGateway(m.image) } : "The first file has no image in it");
    } catch {
      setLook("Nothing readable there. Files must be numbered from 1.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="stack loose">
      <Field label="Metadata folder" hint="The files in it are numbered from 1">{(id, by) => <Input id={id} aria-describedby={by} mono placeholder="ipfs://…/" value={art.base} onChange={(e) => onChange({ ...art, base: e.target.value.trim() })} />}</Field>
      <Field label="File ending" hint="Leave empty if the files have none">{(id, by) => <Input id={id} aria-describedby={by} mono value={art.suffix} onChange={(e) => onChange({ ...art, suffix: e.target.value.trim() })} />}</Field>
      <div><Button loading={busy} disabled={!art.base} onClick={() => void test()}>Look at the first one</Button></div>
      {typeof look === "string" ? <Callout tone="danger" icon="alert">{look}</Callout> : look && <figure className="x-look"><img src={look.image} alt="" className="art smooth" /><figcaption>{look.name}</figcaption></figure>}
      <Checkbox checked={shuffled} onChange={onShuffled}>Hand them out in random order</Checkbox>
      <Callout icon="info">Art on IPFS lasts as long as somebody keeps it there. If you have the images, upload them instead and they stay on X Layer.</Callout>
    </div>
  );
}
