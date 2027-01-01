import { ML_DSA_PRECOMPILE, mainInput, mainKeyFrom, signMain } from "@qwaddle/nest";
import { isAddress, keccak256, toBytes, toHex, type Address } from "viem";
import { useEffect, useState } from "react";
import { btnClass, Button } from "../components/Button";
import { Input } from "../components/Form";
import { Icon } from "../components/Icon";
import { useLoad } from "../components/kit";
import { Callout, Kicker, SectionHead, Skeleton } from "../components/parts";
import { ShareOnX } from "../components/Share";
import { explain, reader } from "../lib/chain";
import { CHAIN_ID, CHAIN_NAME, explorerAddress, explorerTx } from "../lib/config";
import { hasBadge, holderKind } from "../lib/data";
import { revealed } from "../lib/revealed";
import { go } from "../router";
import { useApp } from "../state";

export function CheckPage({ address }: { address?: Address }) {
  return (
    <div className="page x-check">
      <WalletCheck address={address} />
      <PrecompileCheck />
      <Limits />
    </div>
  );
}

/** The key itself, and the transaction that gave it away. */
function Shown({ address }: { address: Address }) {
  const { data, error } = useLoad(() => revealed(address), [address]);
  if (error || data === null) return null;
  if (!data) return <div className="x-shown"><p className="small muted">Looking for the transaction that showed it…</p><Skeleton h={44} /></div>;
  const link = explorerTx(data.hash);
  return (
    <div className="x-shown">
      <p>On {new Date(data.time * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}, {link ? <a className="link" href={link} target="_blank" rel="noreferrer noopener">this transaction</a> : "one transaction"} told the world this wallet's public key:</p>
      <code className="mono x-keyid">{data.publicKey}</code>
      <div><ShareOnX text="I looked up which public key my wallet has already shown the world. Check yours:" path="/check" /></div>
    </div>
  );
}

function WalletCheck({ address }: { address?: Address }) {
  const { connectWallet } = useApp();
  const [text, setText] = useState<string>(address ?? "");
  useEffect(() => setText(address ?? ""), [address]);
  const { data, error } = useLoad(async () => {
    if (!address) return null;
    const [sent, kind, badge, code] = await Promise.all([reader.getTransactionCount({ address }), holderKind(address), hasBadge(address), reader.getCode({ address })]);
    // 0xef0100: an ordinary wallet that delegates to code. Its old key still counts.
    return { sent, kind, badge, contract: kind === "ordinary" && !!code && !code.startsWith("0xef0100") };
  }, [address]);
  return (
    <section aria-labelledby="wallet">
      <Kicker>Check a wallet</Kicker>
      <h1 id="wallet" className="t-brand-xl x-title">Could a quantum computer open it?</h1>
      <form className="x-invite" onSubmit={(e) => { e.preventDefault(); if (isAddress(text)) go(`/check/${text}`); }}>
        <Input aria-label="Address" mono placeholder="0x… any address" value={text} onChange={(e) => setText(e.target.value.trim())} invalid={!!text && !isAddress(text)} />
        <Button type="submit" variant="primary" disabled={!isAddress(text)}>Check</Button>
        <Button icon="wallet" onClick={() => void connectWallet().then((w) => w && go(`/check/${w.address}`), () => {})}>Mine</Button>
      </form>
      {address && (error ? <Callout tone="danger" icon="alert">{error}</Callout> : !data ? <Skeleton h={120} /> : (
        <div className={`panel x-verdict ${data.kind === "ordinary" ? "" : "ok"}`} role="status">
          {data.contract ? (
            <><h2 className="h-md">This is a contract</h2><p>No single key opens it. What moves things out of it is in its own code, which this page cannot judge.</p></>
          ) : (
            <>
              <h2 className="h-md">{data.kind === "ordinary" ? (data.sent ? "Yes, one day" : "Not from what X Layer shows today") : "No ordinary key opens it"}</h2>
              <p>
                {data.kind === "nest" ? "It is a Nest. Its public key is out too, and that is fine: ML-DSA-65 is built so that a quantum computer gains nothing from it."
                  : data.kind === "official" ? "It is one of X Layer's official post-quantum accounts. Only ML-DSA-65 keys own it. You can deliver NFTs from Qwaddle straight to it."
                  : data.kind === "upgraded" ? "Its owner switched the old key off in X Layer's own registry. Qwaddle treats it as quantum-safe."
                  : data.sent ? "Every wallet shows its public key with the first transaction it sends. Today that is harmless. A large enough quantum computer could turn it into the private key. Nobody has one yet, and nobody knows when that changes."
                  : "It has sent nothing on X Layer, so its public key has not been shown here. It may be known from another chain, and the first transaction shows it."}
              </p>
              {data.kind === "ordinary" && data.sent > 0 && <Shown address={address} />}
              <ul className="x-list x-facts">
                <li><Icon name={data.kind === "ordinary" ? "alert" : "check"} /> Old-style key: {data.kind === "ordinary" ? "on" : "none, or switched off"}</li>
                <li><Icon name={data.kind === "official" ? "check" : "x"} /> Official OKX post-quantum account: {data.kind === "official" ? "yes" : "no"}</li>
                <li><Icon name={data.badge ? "check" : "x"} /> X Layer's post-quantum badge (PQSBT): {data.badge ? "yes, it opens early mints here" : CHAIN_ID === 196 ? "no" : "exists only on mainnet"}</li>
              </ul>
              {data.kind === "ordinary" && <p className="small muted">Two ways to fix it: upgrade it to post-quantum inside OKX Wallet, or keep your NFTs in a Nest.</p>}
              {data.kind === "ordinary" && <div className="row wrap-row"><Button variant="primary" icon="shield" onClick={() => go("/")}>Open a Nest</Button><a className={btnClass({})} href="https://web3.okx.com/download" target="_blank" rel="noreferrer noopener"><Icon name="wallet" /> OKX Wallet</a></div>}
            </>
          )}
        </div>
      ))}
    </section>
  );
}

interface Line { what: string; want: boolean; got: boolean }

function PrecompileCheck() {
  const [lines, setLines] = useState<Line[] | null>(null);
  const [ms, setMs] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const key = mainKeyFrom(crypto.getRandomValues(new Uint8Array(32)));
      const digest = keccak256(toBytes(`Checked from a browser at ${Date.now()}`));
      const t = performance.now();
      const sig = signMain(key, digest);
      setMs(performance.now() - t);
      const altered = toBytes(sig);
      altered[altered.length >> 1]! ^= 1;
      const ask = async (s: `0x${string}`, d = digest) => {
        const { data } = await reader.call({ to: ML_DSA_PRECOMPILE, data: mainInput(key.publicKey, s, d) });
        return !!data && BigInt(data) === 1n;
      };
      const [good, bad, other] = await Promise.all([ask(sig), ask(toHex(altered)), ask(sig, keccak256(digest))]);
      setLines([
        { what: "The signature as made", want: true, got: good },
        { what: "The same signature with one bit flipped", want: false, got: bad },
        { what: "The same signature on another message", want: false, got: other },
      ]);
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="section" aria-labelledby="pre">
      <SectionHead id="pre" kicker={<Kicker tone="aurora">Don't take our word</Kicker>} title={`Ask ${CHAIN_NAME} yourself`} />
      <div className="panel x-pre">
        <p>This makes a throwaway ML-DSA-65 key in your browser, signs with it, and asks X Layer's built-in verifier three questions. No wallet, no gas, and no server of ours in between.</p>
        <div><Button variant="primary" loading={busy} onClick={() => void run()}>{lines ? "Run it again" : "Run the check"}</Button></div>
        {error && <Callout tone="danger" icon="alert">{error}</Callout>}
        {lines && (
          <ul className="x-lines" role="status">
            {lines.map((l) => <li key={l.what} className={l.got === l.want ? "ok" : "broken"}><span className="x-stamp sm">{l.got ? "Accepted" : "Refused"}</span>{l.what}</li>)}
            <li className="faint small">Signed here in {ms.toFixed(0)} ms. Asked <a href={explorerAddress(ML_DSA_PRECOMPILE) ?? undefined} target="_blank" rel="noreferrer noopener" className="mono">{ML_DSA_PRECOMPILE.slice(0, 14)}…0100</a></li>
          </ul>
        )}
      </div>
    </section>
  );
}

const SAFE: [string, string][] = [
  ["Moving, listing, sending an NFT in a Nest", "ML-DSA-65, checked by X Layer"],
  ["An official X Layer post-quantum account", "ML-DSA-65, through X Layer's own account contracts"],
  ["Minting", "Same signature, checked in the same transaction"],
  ["OKB a Nest earns from sales", "ML-DSA-65"],
  ["Replacing a lost key", "SLH-DSA-SHA2-128s, plus two days"],
  ["Qwaddle's own fees", "Held by a Nest, like yours"],
];
const NOT: [string, string][] = [
  ["The wallet that pays gas", "Ordinary. It can only pay or refuse, never change what you signed"],
  ["OKB before it enters a Nest, or after it leaves", "Whatever the other account uses"],
  ["Passkeys", "They belong to this web address, and your phone maker may copy them between your devices"],
  ["Mint passes and invite codes", "Ordinary. The worst a thief gets is that one place in line"],
  ["X Layer itself: its sequencer and bridge", "Run by X Layer, outside our control"],
  ["This website", "It makes and uses your key inside your browser. If this site were hacked, it could misuse a Nest you open. Its code is public"],
];

function Limits() {
  return (
    <section className="section" aria-labelledby="limits">
      <SectionHead id="limits" title="What is protected, and what is not" />
      <div className="x-keys">
        <div className="panel x-list-card ok"><h3 className="h-sm"><Icon name="shield" /> Post-quantum</h3><dl>{SAFE.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl></div>
        <div className="panel x-list-card"><h3 className="h-sm"><Icon name="info" /> Still ordinary</h3><dl>{NOT.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl></div>
      </div>
      <Callout icon="alert">The contracts have not been audited by a third party. Keep only what you can afford to lose.</Callout>
    </section>
  );
}
