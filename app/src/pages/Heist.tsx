import { executeDigest, mainKeyFrom, signMain } from "@qwaddle/nest";
import { heistAbi, nestAbi } from "@qwaddle/nest/abi";
import { BaseError, encodeFunctionData, toBytes, toHex, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { useEffect, useRef, useState } from "react";
import { Button } from "../components/Button";
import { Icon, type IconName } from "../components/Icon";
import { Addr, ago, int, itemLink, LoadError, okb, TokenImg, useLoad } from "../components/kit";
import { Callout, CopyAddress, EmptyState, Kicker, SectionHead, Skeleton, Stat, Ticker } from "../components/parts";
import { Table, Td, Th } from "../components/Data";
import { explain, reader, waitFor } from "../lib/chain";
import { CHAIN_ID, explorerTx } from "../lib/config";
import { heist, nestInfo, tokens } from "../lib/data";
import { sendCall, sponsor, type Transaction } from "../lib/nest";
import { useApp } from "../state";

const METHODS: { icon: IconName; title: string; text: string }[] = [
  { icon: "wallet", title: "Use the leaked wallet key", text: "Sign with the private key above. For an ordinary NFT this is all a thief needs." },
  { icon: "key", title: "Bring my own quantum key", text: "Make a fresh ML-DSA-65 key and sign perfectly well, just not as the owner." },
  { icon: "copy", title: "Reuse a real signature", text: "Take a signature this Nest truly made once, from the public chain, and attach it to the theft." },
];
const HOW = ["Leaked wallet key", "Own quantum key", "Reused signature", "Something else"];
const REASON: Record<string, string> = { "0x5cd5d233": "Bad signature", "0x00000000": "It worked" };

export function HeistPage() {
  const { deployment, pay, tell, refresh } = useApp();
  const { data, error, retry } = useLoad(async () => {
    const h = await heist();
    if (!h) return { h: null };
    const [token] = await tokens({ address: h.collection, totalMinted: h.tokenId }, h.tokenId, h.tokenId);
    return { h, token };
  }, [], 12_000);
  const [trying, setTrying] = useState<number | null>(null);
  const [answer, setAnswer] = useState<{ method: number; reason: string; tx: Transaction; hash?: Hex } | null>(null);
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
      const calls = [sendCall(h.collection, h.nest, loot, h.tokenId)];
      const digest = executeDigest(CHAIN_ID, h.nest, calls, info.nonce, deadline);
      let pk: Hex = deployment.heistPublicKey ?? "0x";
      let sig: Hex;
      if (method === 0) sig = await privateKeyToAccount(deployment.heistWalletKey!).sign({ hash: digest });
      else if (method === 1) {
        const key = mainKeyFrom(crypto.getRandomValues(new Uint8Array(32)));
        pk = key.publicKey;
        sig = signMain(key, digest);
      } else sig = deployment.heistOldSignature ?? toHex(toBytes(digest));
      const tx = { to: deployment.heist!, value: 0n, data: encodeFunctionData({ abi: heistAbi, functionName: "attempt", args: [method, calls, deadline, pk, sig] }) };
      // X Layer's own answer, asked directly.
      let reason = "It worked";
      try {
        await reader.simulateContract({ address: h.nest, abi: nestAbi, functionName: "execute", args: [calls, deadline, pk, sig] });
      } catch (e) {
        const name = e instanceof BaseError ? ((e.walk((x) => !!(x as { data?: { errorName?: string } }).data?.errorName) as { data?: { errorName?: string } } | null)?.data?.errorName) : null;
        if (!name) throw e;
        reason = name;
      }
      const free = await sponsor(tx);
      setAnswer({ method, reason, tx, hash: "hash" in free ? free.hash : undefined });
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
          <p className="body-lg">A Nest holds this penguin{h?.prize ? <> and <b>{okb(h.prize)} OKB</b></> : ""}. Below is the private key of the wallet that opened it and paid its gas. Take it, and take everything, if you can.</p>
          <div className="panel x-leak">
            <div className="x-leak-k">Private key of the wallet, really</div>
            {deployment?.heistWalletKey ? <CopyAddress address={deployment.heistWalletKey} chars={10} label="Copy the private key" /> : <Skeleton h={20} />}
            <div className="x-leak-k">The Nest</div>
            {h ? <Addr a={h.nest} /> : <Skeleton h={20} />}
          </div>
          <p className="hint">Never send money to that wallet. Everyone has its key.</p>
        </div>
        <div className="x-heist-art">
          <a className="x-frame px-frame" href={h ? `#${itemLink(h.collection, h.tokenId)}` : undefined}><TokenImg col={h?.collection ?? "0x"} token={data?.token} /></a>
          <div className="x-stats panel">
            <Stat label="Attempts" value={h ? <Ticker value={h.attempts} /> : "…"} />
            <Stat label="Stolen" value={h ? (h.winner ? "1" : "0") : "…"} />
          </div>
        </div>
      </div>

      <section className="section" aria-labelledby="ways">
        <SectionHead id="ways" title="Pick a method" />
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
            <div className={`panel x-answer ${answer.reason === "It worked" ? "" : "refused"}`}>
              <div className="x-stamp">{answer.reason === "It worked" ? "It worked" : "Refused"}</div>
              <div className="stack tight">
                <b>X Layer said: {answer.reason === "BadSignature" ? "bad signature" : answer.reason}.</b>
                <span className="muted">{["The wallet key is real, but the Nest never asks for it.", "Your signature is valid. It just is not the owner's.", "That signature was for another action. It fits nothing else."][answer.method]}</span>
                {answer.hash ? <a href={explorerTx(answer.hash) ?? undefined} target="_blank" rel="noreferrer noopener">Your attempt is on the record <Icon name="ext" size="sm" /></a>
                  : <div><Button size="sm" onClick={() => void pay("Record the attempt", answer.tx, "Your attempt is on the record.")}>Put it on the public record</Button></div>}
              </div>
            </div>
          )}
        </div>
        <Callout icon="info">Better idea? The contracts are open. Call the Nest yourself with anything you like: whoever gets the penguin out keeps it and the prize.</Callout>
      </section>

      <section className="section" aria-labelledby="record">
        <SectionHead id="record" title="On the record" />
        <div className="panel act-table">
          {h?.recent.length ? (
            <Table caption="Latest attempts">
              <thead><tr><Th>Who</Th><Th>Method</Th><Th>Result</Th><Th num>When</Th></tr></thead>
              <tbody>{h.recent.map((r, i) => <tr key={i}><Td><Addr a={r.thief} /></Td><Td>{HOW[r.method]}</Td><Td>{REASON[r.reason] ?? "Refused"}</Td><Td num><span className="faint">{ago(r.time)}</span></Td></tr>)}</tbody>
            </Table>
          ) : h ? <EmptyState compact title="Be the first to try" /> : <Skeleton h={120} />}
        </div>
        {h && <p className="hint x-foot">{HOW.slice(0, 3).map((n, i) => `${n}: ${int(h.byMethod[i] ?? 0)}`).join(" · ")}</p>}
      </section>
    </div>
  );
}
