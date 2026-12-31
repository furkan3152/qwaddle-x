import { useState } from "react";
import type { Address } from "viem";
import { askXLayer, birthOf, byteAt, flipBit } from "../lib/birth";
import { explain } from "../lib/chain";
import { explorerTx } from "../lib/config";
import { Button } from "./Button";
import { Icon } from "./Icon";
import { useLoad } from "./kit";
import { Skeleton } from "./parts";
import { ShareOnX } from "./Share";

const CELLS = 96;

/**
 * Lets anyone replay the quantum-safe signature an NFT was minted with, then damage one bit of it
 * and watch X Layer refuse it. Nothing here goes through a server of ours.
 */
export function BirthSignature({ collection, id, name, path }: { collection: Address; id: number; name: string; path: string }) {
  const { data: birth } = useLoad(() => birthOf(collection, id), [collection, id]);
  const [flipped, setFlipped] = useState<number | null>(null);
  const [answer, setAnswer] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (birth === null) return null;

  // Each square stands for one byte, evenly spread over the 3,309 bytes of the signature.
  const spot = (cell: number) => Math.floor((cell * 3309) / CELLS);
  const ask = async (cell: number | null) => {
    if (!birth) return;
    setFlipped(cell);
    setBusy(true);
    setError(null);
    try {
      setAnswer(await askXLayer(birth.publicKey, cell === null ? birth.signature : flipBit(birth.signature, spot(cell)), birth.digest));
    } catch (e) {
      setAnswer(null);
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel x-birth" aria-labelledby="birth">
      <h2 id="birth" className="h-sm"><Icon name="shield" /> Birth signature</h2>
      <p className="muted small">This NFT was minted with a quantum-safe signature. It is public, so X Layer can check it again right now. Then tap a square to change one bit of it.</p>
      {!birth ? <Skeleton h={76} /> : (
        <div className="x-sig" role="group" aria-label="The signature. Each button changes one bit of it.">
          {Array.from({ length: CELLS }, (_, i) => (
            <button key={i} type="button" className={flipped === i ? "on" : ""} aria-pressed={flipped === i} aria-label={`Change byte ${spot(i) + 1}`} disabled={busy}
              style={{ ["--v" as string]: byteAt(birth.signature, spot(i)) / 255 }} onClick={() => void ask(flipped === i ? null : i)} />
          ))}
        </div>
      )}
      <div className="x-birth-row" aria-live="polite">
        {answer === null ? <Button variant="primary" loading={busy} disabled={!birth} onClick={() => void ask(null)}>Ask X Layer</Button> : (
          <>
            <span className={`x-stamp sm ${answer ? "" : "no"}`}>{busy ? "…" : answer ? "Accepted" : "Refused"}</span>
            <span className="small">{answer ? "The signature is intact." : "One bit out of 26,472 is different, and X Layer refuses it."}</span>
            {flipped !== null && <Button size="sm" onClick={() => void ask(null)}>Put it back</Button>}
          </>
        )}
      </div>
      {error && <p className="hint err">{error}</p>}
      {birth && (
        <div className="row wrap-row">
          {explorerTx(birth.hash) && <a className="btn sm secondary" href={explorerTx(birth.hash)!} target="_blank" rel="noreferrer noopener"><Icon name="ext" size="sm" /> Its mint</a>}
          <ShareOnX text={`${name} was born with a quantum-safe signature. Break one bit of it and watch X Layer refuse it.`} path={path} />
        </div>
      )}
    </section>
  );
}
