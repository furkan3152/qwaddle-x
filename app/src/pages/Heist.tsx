import { executeDigest, mainKeyFrom, signMain } from "@qwaddle/nest";
import { heistAbi, nestAbi, twinAbi } from "@qwaddle/nest/abi";
import { BaseError, encodeAbiParameters, encodeFunctionData, keccak256, parseAbiParameters, toHex, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { useEffect, useRef, useState } from "react";
import { Button } from "../components/Button";
import { Icon, type IconName } from "../components/Icon";
import { Addr, ago, int, itemLink, LoadError, okb, short, TokenImg, useLoad } from "../components/kit";
import { Callout, CopyAddress, EmptyState, Kicker, SectionHead, Skeleton, Ticker } from "../components/parts";
import { Table, Td, Th } from "../components/Data";
import { explain, reader, waitFor } from "../lib/chain";
import { CHAIN_ID, explorerTx } from "../lib/config";
import { askXLayer } from "../lib/birth";
import { heist, nestInfo, same, tokens } from "../lib/data";
import { gasPayer, sendCall, sponsor, type Transaction } from "../lib/nest";
import { ShareOnX } from "../components/Share";
import { useApp } from "../state";

const METHODS: { icon: IconName; title: string; text: string }[] = [
  { icon: "wallet", title: "Use the leaked wallet key", text: "One key, two penguins. It takes the one in the ordinary wallet. Then it tries the one in the Nest." },
  { icon: "key", title: "Bring my own quantum key", text: "Make a fresh ML-DSA-65 key and sign perfectly well, just not as the owner." },
  { icon: "copy", title: "Reuse a real signature", text: "Take a signature this Nest truly made once, from the public chain, and attach it to the theft." },
];
const HOW = ["Leaked wallet key", "Own quantum key", "Reused signature", "Something else"];
const REASON: Record<string, string> = { "0x5cd5d233": "Bad signature", "0x00000000": "It worked" };

interface Answer {
  method: number;
  /** What the Nest said, and what X Layer's verifier said about the signature alone. */
  stolen: boolean;
  valid: boolean | null;
  tx: Transaction;
  hash?: Hex;
  /** The leaked key on the twin in the ordinary wallet: it works, every time. */
  twin?: { hash?: Hex; refused?: string };
}

export function HeistPage() {
  const { deployment, pay, tell, refresh } = useApp();
  const { data, error, retry } = useLoad(async () => {
    const h = await heist();
    if (!h) return { h: null };
    const [token] = await tokens({ address: h.collection, totalMinted: h.tokenId }, h.tokenId, h.tokenId);
    return { h, token, ours: await gasPayer() };
  }, [], 12_000);
  const [trying, setTrying] = useState<number | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const h = data?.h;
  const verdict = useRef<HTMLDivElement>(null);
  useEffect(() => { if (answer) verdict.current?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }, [answer]);

  const attempt = async (method: number) => {
    if (!h || !deployment) return;
    setTrying(method);
    setAnswer(null);
    try {
      const zero = `0x${"00".repeat(32)}` as Hex;
      const [info, block] = await Promise.all([nestInfo(h.nest, { main: zero, recovery: zero }), reader.getBlock()]);
      const deadline = block.timestamp + 600n;
      const loot = "0x000000000000000000000000000000000000dEaD" as Address;
      const leaked = privateKeyToAccount(deployment.heistWalletKey!);
      let twin: Answer["twin"];
      if (method === 0 && deployment.twin) {
        // Somewhere new each time, so that every theft is a transaction of its own.
        const away = toHex(crypto.getRandomValues(new Uint8Array(20)));
        const say = encodeAbiParameters(parseAbiParameters("string, uint256, address, address"), ["Take the twin", BigInt(CHAIN_ID), deployment.twin, away]);
        const args = [away, await leaked.signMessage({ message: { raw: keccak256(say) } })] as const;
        await reader.simulateContract({ address: deployment.twin, abi: twinAbi, functionName: "take", args });
        const sent = await sponsor({ to: deployment.twin, value: 0n, data: encodeFunctionData({ abi: twinAbi, functionName: "take", args }) });
        twin = "hash" in sent ? { hash: sent.hash } : { refused: sent.refused };
      }
      const calls = [sendCall(h.collection, h.nest, loot, h.tokenId)];
      const digest = executeDigest(CHAIN_ID, h.nest, calls, info.nonce, deadline);
      let pk: Hex = deployment.heistPublicKey ?? "0x";
      let sig: Hex;
      if (method === 0) sig = await leaked.sign({ hash: digest });
      else if (method === 1) {
        const key = mainKeyFrom(crypto.getRandomValues(new Uint8Array(32)));
        pk = key.publicKey;
        sig = signMain(key, digest);
      } else {
        if (!deployment.heistOldSignature) throw new Error("There is no old signature to copy yet");
        sig = deployment.heistOldSignature;
      }
      const tx = { to: deployment.heist!, value: 0n, data: encodeFunctionData({ abi: heistAbi, functionName: "attempt", args: [method, calls, deadline, pk, sig] }) };
      // An ordinary signature is no ML-DSA signature at all, so X Layer's verifier has nothing to say about it.
      const valid = method === 0 ? null : await askXLayer(pk, sig, digest);
      let stolen = true;
      try {
        await reader.simulateContract({ address: h.nest, abi: nestAbi, functionName: "execute", args: [calls, deadline, pk, sig] });
      } catch (e) {
        const name = e instanceof BaseError ? ((e.walk((x) => !!(x as { data?: { errorName?: string } }).data?.errorName) as { data?: { errorName?: string } } | null)?.data?.errorName) : null;
        if (!name) throw e;
        stolen = false;
      }
      const free = await sponsor(tx);
      setAnswer({ method, stolen, valid, tx, twin, hash: "hash" in free ? free.hash : undefined });
      if ("hash" in free) await waitFor(free.hash).then(refresh);
    } catch (e) {
      tell("err", "The attempt did not reach X Layer", explain(e));
    } finally {
      setTrying(null);
    }
  };

  if (data && !h) return <div className="page"><EmptyState as="h1" pose="sleep" title="The heist has not started yet">Come back soon.</EmptyState></div>;
  return (
    <div className="page x-heist">
      {error && <LoadError error={error} retry={retry} />}
      <div className="x-heist-top">
        <div className="stack loose">
          <Kicker tone="gold">An open invitation</Kicker>
          <h1 className="t-brand-xl x-title">Steal this penguin</h1>
          <p className="body-lg">This private key belongs to a real wallet. {h?.twin ? "One penguin sits in that wallet. Its twin sits in a Nest the same wallet opened and paid for." : "That wallet opened a Nest, and paid for it, and the Nest holds this penguin."} Take what you can.</p>
          <div className="panel x-leak">
            <div className="x-leak-k">The wallet's private key, really</div>
            {deployment?.heistWalletKey ? <CopyAddress address={deployment.heistWalletKey} chars={10} label="Copy the private key" /> : <Skeleton h={20} />}
          </div>
          <div className="row wrap-row">
            <Button variant="primary" size="lg" icon="key" loading={trying === 0} disabled={trying !== null || !h || !!h.winner} onClick={() => void attempt(0)}>{h?.twin ? "Use the key on both" : "Use the leaked key"}</Button>
          </div>
          <p className="hint">Nothing to install. Never send money to that wallet: everyone has its key.</p>
        </div>
        <div className={`x-heist-art ${h?.twin ? "two" : ""}`}>
          {h?.twin && (
            <figure className="x-twin">
              <div className="x-frame px-frame"><TokenImg col={h.collection} token={data?.token} /></div>
              <figcaption><b>In the ordinary wallet</b><span className="x-big num">{int(h.twin.taken)}</span><span className="muted small">times stolen. We put it back each time</span></figcaption>
            </figure>
          )}
          <figure className="x-twin safe">
            <a className="x-frame px-frame" href={h ? `#${itemLink(h.collection, h.tokenId)}` : undefined}><TokenImg col={h?.collection ?? "0x"} token={data?.token} /></a>
            <figcaption><b>In the Nest</b><span className="x-big num ok">{h ? (h.winner ? "1" : "0") : "…"}</span><span className="muted small">times stolen, in {h ? <Ticker value={h.attempts} /> : "…"} attempts</span></figcaption>
          </figure>
        </div>
      </div>

      <section className="section" aria-labelledby="ways">
        <SectionHead id="ways" title="Or try it your way" />
        <div className="x-methods">
          {METHODS.map((m, i) => (
            <button key={m.title} type="button" className="panel x-method" disabled={trying !== null || !h || !!h.winner} onClick={() => void attempt(i)}>
              <Icon name={m.icon} /><b>{m.title}</b><span className="muted small">{m.text}</span>
              <span className="btn secondary sm">{trying === i ? "Asking X Layer…" : "Try it"}</span>
            </button>
          ))}
        </div>
        <div aria-live="polite" ref={verdict}>
          {answer && (
            <>
            {answer.twin && (
              <div className="panel x-answer took">
                <div className="x-stamp">{answer.twin.hash ? "Stolen" : "Key accepted"}</div>
                <div className="stack tight">
                  <b>The penguin in the ordinary wallet: the key was enough.</b>
                  <span className="muted">{answer.twin.hash ? "This is how NFTs are lost today. One key, and it is gone." : `X Layer would let it go. Nothing was sent this time. ${answer.twin.refused ?? ""}`}</span>
                  {answer.twin.hash && explorerTx(answer.twin.hash) && <a href={explorerTx(answer.twin.hash)!} target="_blank" rel="noreferrer noopener">See the theft on X Layer <Icon name="ext" size="sm" /></a>}
                </div>
              </div>
            )}
            <div className={`panel x-answer ${answer.stolen ? "" : "refused"}`}>
              <div className="x-stamp">{answer.stolen ? "It worked" : "Refused"}</div>
              <div className="stack tight">
                <b>{answer.valid === null ? "The penguin in the Nest: refused. It obeys only ML-DSA-65." : answer.valid ? "X Layer's verifier: a valid signature. The Nest: not my key." : "X Layer's verifier: not a signature for this action."}</b>
                <span className="muted">{["Same key, same wallet, same minute. The Nest never gave it any power.", "You signed correctly, with a key that owns nothing in this Nest.", "It was made for another action, and it fits nothing else."][answer.method]}</span>
                <div className="row wrap-row">
                  {answer.hash ? explorerTx(answer.hash) && <a href={explorerTx(answer.hash)!} target="_blank" rel="noreferrer noopener">Your attempt is on the record <Icon name="ext" size="sm" /></a>
                    : <Button size="sm" onClick={() => void pay("Record the attempt", answer.tx, "Your attempt is on the record.")}>Put it on the public record</Button>}
                  <ShareOnX text="One leaked key, two penguins. I stole the one in the wallet. The one in the Nest would not move." path="/heist" />
                </div>
              </div>
            </div>
            </>
          )}
        </div>
        <Callout icon="info">Better idea? The contracts are open. Call the Nest yourself with anything you like: whoever gets the penguin out keeps it{h?.prize ? " and the prize" : ""}.</Callout>
      </section>

      <section className="section" aria-labelledby="record">
        <SectionHead id="record" title="On the record" />
        <div className="panel act-table">
          {h?.recent.length ? (
            <Table caption="Latest attempts">
              <thead><tr><Th>Sent by</Th><Th>Method</Th><Th>Result</Th><Th num>When</Th></tr></thead>
              <tbody>{h.recent.map((r, i) => <tr key={i}><Td>{same(r.thief, data?.ours) ? <span title={short(r.thief)}>A visitor, we paid the gas</span> : <Addr a={r.thief} />}</Td><Td>{HOW[r.method]}</Td><Td>{REASON[r.reason] ?? "Refused"}</Td><Td num><span className="faint">{ago(r.time)}</span></Td></tr>)}</tbody>
            </Table>
          ) : h ? <EmptyState compact title="Be the first to try" /> : <Skeleton h={120} />}
        </div>
        {h && <p className="hint x-foot">{HOW.slice(0, 3).map((n, i) => `${n}: ${int(h.byMethod[i] ?? 0)}`).join(" · ")}</p>}
      </section>
    </div>
  );
}
