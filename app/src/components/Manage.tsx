import { collectionAbi } from "@qwaddle/nest/abi";
import { concat, zeroHash, type Address, type Hex } from "viem";
import { useMemo, useState } from "react";
import type { Collection } from "../lib/data";
import { call } from "../lib/nest";
import { listProblems, LIST_BATCH, parseList, saleFrom, saleProblems, termsOf, type Sale } from "../lib/sale";
import { textError } from "../lib/studio";
import { useApp } from "../state";
import { Button } from "./Button";
import { Field, Input, Textarea } from "./Form";
import { Icon } from "./Icon";
import { int } from "./kit";
import { Callout } from "./parts";
import { SaleForm } from "./SaleForm";

/** What a creator can still change after launch. Only they see it, and each change needs their Nest's key. */
export function Manage({ col, onDone }: { col: Collection; onDone: () => void }) {
  const { act, busy } = useApp();
  const [sale, setSale] = useState<Sale>(() => saleFrom(col.terms));
  const [about, setAbout] = useState({ description: col.description, link: col.link });
  const [supply, setSupply] = useState("");
  const holders = useMemo(() => parseList(sale.list), [sale.list]);
  const problems = [...saleProblems(sale, col.terms.passRoot !== zeroHash), ...listProblems(holders)];
  const aboutProblem = textError(about.description, 0, 1000, "Description") ?? (about.link && !/^https:\/\/\S{4,}$/.test(about.link) ? "The link must start with https://" : null);
  const left = col.reserve - col.reserveMinted;

  const saveSale = async () => {
    let root: Hex = col.terms.passRoot;
    const calls = [];
    if (holders.addresses.length) {
      const { StandardMerkleTree } = await import("@openzeppelin/merkle-tree");
      root = StandardMerkleTree.of(holders.addresses.map((h) => [h]), ["address"]).root as Hex;
      calls.push(call(col.address, collectionAbi, "clearList"));
      for (let i = 0; i < holders.addresses.length; i += LIST_BATCH) calls.push(call(col.address, collectionAbi, "publishList", [concat(holders.addresses.slice(i, i + LIST_BATCH))]));
    }
    calls.push(call(col.address, collectionAbi, "setTerms", [termsOf(sale, root, col.terms)]));
    if (await act({ title: "Change how it sells", calls, done: "The new terms are live." })) onDone();
  };
  const run = async (title: string, functionName: string, args: unknown[], done: string) => {
    if (await act({ title, calls: [call(col.address, collectionAbi, functionName, args)], done })) onDone();
  };
  const newMax = Number(supply);
  const badSupply = supply && !(Number.isInteger(newMax) && newMax >= col.totalMinted && newMax >= 1 && newMax < col.maxSupply) ? `A whole number from ${int(Math.max(1, col.totalMinted))} to ${int(col.maxSupply - 1)}` : null;

  return (
    <details className="panel x-manage">
      <summary><Icon name="settings" /> Manage your collection</summary>
      <div className="x-manage-grid">
        <section className="stack loose" aria-label="How it sells">
          <h3 className="h-sm">How it sells</h3>
          <SaleForm sale={sale} onChange={setSale} holders={holders} hasList={col.terms.passRoot !== zeroHash} />
          {problems[0] && <p className="hint err">{problems[0]}</p>}
          <div><Button variant="primary" disabled={!!problems.length} loading={!!busy} onClick={() => void saveSale()}>Save</Button></div>
        </section>
        <section className="stack loose" aria-label="Page and supply">
          <h3 className="h-sm">Its page</h3>
          <Field label="Description">{(id) => <Textarea id={id} rows={4} value={about.description} onChange={(e) => setAbout({ ...about, description: e.target.value })} maxLength={1000} />}</Field>
          <Field label="Website or community" error={aboutProblem}>{(id, by) => <Input id={id} aria-describedby={by} placeholder="https://" value={about.link} onChange={(e) => setAbout({ ...about, link: e.target.value.trim() })} />}</Field>
          <div><Button disabled={!!aboutProblem} loading={!!busy} onClick={() => void run("Change the page", "setAbout", [about.description, about.link], "The page is updated.")}>Save the page</Button></div>
          {left > 0 && (
            <>
              <h3 className="h-sm">Your reserve</h3>
              <p className="muted small">{int(left)} free NFTs are still yours to mint.</p>
              <div><Button loading={!!busy} onClick={() => void run("Mint my reserve", "mintReserve", [BigInt(Math.min(left, 20)), col.creator as Address], "They are in your Nest.")}>Mint {int(Math.min(left, 20))} into my Nest</Button></div>
            </>
          )}
          <h3 className="h-sm">Make it smaller, or end the mint</h3>
          <Field label="New supply" hint={`Now ${int(col.maxSupply)}, minted ${int(col.totalMinted)}. It can never grow again.`} error={badSupply}>{(id, by) => <Input id={id} aria-describedby={by} inputMode="numeric" value={supply} onChange={(e) => setSupply(e.target.value.replace(/\D/g, ""))} />}</Field>
          <div><Button variant="danger-ghost" disabled={!supply || !!badSupply} loading={!!busy} onClick={() => { if (confirm(`Set the supply to ${newMax}? This cannot be undone.`)) void run("Reduce the supply", "reduceSupply", [newMax], "The supply is smaller now."); }}>Set the new supply</Button></div>
          <Callout icon="info">Mint income and royalties go straight to your payout account with every sale. There is nothing to withdraw.</Callout>
        </section>
      </div>
    </details>
  );
}
