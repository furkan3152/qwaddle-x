import { useRef, useState } from "react";
import { collections, holdersOf } from "../lib/data";
import type { HolderList, Sale } from "../lib/sale";
import { Button } from "./Button";
import { Checkbox, Field, Input, PriceInput, Select, Textarea } from "./Form";
import { int, useLoad } from "./kit";

/** Price, limit and who may mint when. Used at launch and later by the creator. */
export function SaleForm({ sale: s, onChange, holders, hasList }: { sale: Sale; onChange: (s: Sale) => void; holders: HolderList; hasList?: boolean }) {
  const file = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  // Holders of collections that started here. They already have a Nest, so their place needs no signature.
  const { data: others } = useLoad(async () => (s.holders ? (await collections()).filter((c) => c.totalMinted) : []), [s.holders]);
  const invite = async (address: string) => {
    const col = others?.find((c) => c.address === address);
    if (!col) return;
    setAdding(true);
    const more = await holdersOf(col).catch(() => []);
    set({ list: [s.list.trim(), ...more].filter(Boolean).join("\n") });
    setAdding(false);
  };
  const set = (x: Partial<Sale>) => onChange({ ...s, ...x });
  const early = s.badge || s.holders;
  return (
    <div className="stack loose">
      <div className="x-two">
        <Field label="Price" hint={Number(s.price) ? "Qwaddle keeps 2.5% of a paid mint" : "0 is a free mint"}>{(id, by) => <PriceInput id={id} aria-describedby={by} value={s.price} onChange={(e) => set({ price: e.target.value })} />}</Field>
        <Field label="Limit per person">{(id) => <Input id={id} size="lg" inputMode="numeric" value={s.perAccount} onChange={(e) => set({ perAccount: e.target.value.replace(/\D/g, "") })} />}</Field>
      </div>
      <Checkbox checked={s.everyone} onChange={(everyone) => set({ everyone })}>Everyone can mint</Checkbox>
      {s.everyone && <Field label="From" hint="Empty means as soon as it is live. Your own time zone.">{(id, by) => <Input id={id} aria-describedby={by} type="datetime-local" value={s.publicAt} onChange={(e) => set({ publicAt: e.target.value })} />}</Field>}
      <Checkbox checked={s.holders} onChange={(on) => set({ holders: on })}>People on my list, such as my token's holders</Checkbox>
      {s.holders && (
        <Field label="Their addresses"
          hint={holders.addresses.length ? `${int(holders.addresses.length)} ${holders.addresses.length === 1 ? "address" : "addresses"}, one place each${holders.repeated ? `. ${int(holders.repeated)} repeated ones left out` : ""}` : hasList ? "A list is already in place. Add addresses here only to replace it." : "One per line, or a CSV file from an explorer"}
          error={holders.bad.length ? `Not an address: ${holders.bad[0]}` : null}>
          {(id, by) => (
            <>
              <Textarea id={id} aria-describedby={by} rows={4} className="mono" value={s.list} onChange={(e) => set({ list: e.target.value })} />
              <input ref={file} type="file" accept=".csv,.txt,text/csv,text/plain" hidden onChange={(e) => { void e.target.files?.[0]?.text().then((t) => set({ list: s.list ? `${s.list}\n${t}` : t })); e.target.value = ""; }} />
              <div className="row wrap-row">
                <Button size="sm" icon="upload" onClick={() => file.current?.click()}>Add a file</Button>
                {!!others?.length && (
                  <Select aria-label="Add the holders of a Qwaddle collection" value="" disabled={adding} onChange={(v) => void invite(v)}
                    options={[{ value: "", label: adding ? "Adding…" : "Add holders of…" }, ...others.map((c) => ({ value: c.address, label: c.name }))]} />
                )}
              </div>
            </>
          )}
        </Field>
      )}
      <Checkbox checked={s.badge} onChange={(badge) => set({ badge })}>Holders of X Layer's post-quantum badge (PQSBT)</Checkbox>
      {early && (
        <div className="x-two">
          <Field label="Price for these groups">{(id) => <PriceInput id={id} value={s.earlyPrice} onChange={(e) => set({ earlyPrice: e.target.value })} />}</Field>
          <Field label="They can start" hint="Empty means at once">{(id, by) => <Input id={id} size="lg" aria-describedby={by} type="datetime-local" value={s.earlyAt} onChange={(e) => set({ earlyAt: e.target.value })} />}</Field>
        </div>
      )}
    </div>
  );
}
