import { nestAbi } from "@qwaddle/nest/abi";
import { recoverDigest } from "@qwaddle/nest";
import { encodeFunctionData, isAddress, type Address } from "viem";
import { useEffect, useState } from "react";
import { Button } from "../components/Button";
import { Field, Input, PriceInput } from "../components/Form";
import { Icon } from "../components/Icon";
import { CollectionAvatar, colLink, int, LoadError, NftCard, okb, useLoad } from "../components/kit";
import { RecoveryCode } from "../components/OpenNest";
import { Modal } from "../components/Overlay";
import { Callout, CopyAddress, EmptyState, Kicker, SectionHead, Skeleton, Stat } from "../components/parts";
import { Qelvin } from "../components/Qelvin";
import { CHAIN_ID } from "../lib/config";
import { isOpen, ownPlace } from "../lib/passes";
import { collections, collectionsBy, collectionsOf, listingsIn, same, tokens } from "../lib/data";
import { ethInputError, parseEthInput } from "../lib/ethText";
import { createPasskey, mainIdOf, newRecoveryCode, NoPrf, passkeysLikely, recoveryIdOf, recoverySecret, signRecoveryWith, type SavedNest, save, usePasskey, unlockWith, randomSecret, lockInBox } from "../lib/keys";
import { call } from "../lib/nest";
import { explain, reader } from "../lib/chain";
import { useApp } from "../state";

export function NestPage() {
  const { deployment, saved, nest, unlocked, setDialog, lockNest, forgetNest, act, busy } = useApp();
  const { data, error, retry } = useLoad(async () => {
    if (!saved) return null;
    const cols = await collectionsOf(saved.nest);
    const mine = (await Promise.all(cols.map(async (col) => (await tokens(col)).filter((t) => same(t.owner, saved.nest)).map((token) => ({ col, token }))))).flat();
    const live = (await Promise.all(cols.map(listingsIn))).flat();
    // Lists this Nest is on, and has not used yet.
    const open = (await collections()).filter((c) => c.totalMinted < c.maxSupply && isOpen(c.terms.passStart));
    const places = (await Promise.all(open.map(async (c) => ((await ownPlace(c, saved.nest).catch(() => null)) ? c : null)))).filter((c) => !!c);
    const made = await collectionsBy(saved.nest);
    return { mine, live, places, made };
  }, [saved?.nest], 30_000);
  const [modal, setModal] = useState<"out" | "code" | null>(null);

  if (!saved) {
    return (
      <div className="page">
        <EmptyState as="h1" pose="wave" title="Your Nest will live here" action={<div className="row wrap-row x-center"><Button variant="primary" size="lg" icon="shield" onClick={() => setDialog("open-nest")}>Make a Nest</Button><Button size="lg" icon="key" onClick={() => setDialog("open-nest")}>I already have one</Button></div>}>
          Your own account on X Layer. It opens with your fingerprint or a password, and no wallet key can touch it. It takes a minute and costs nothing.
          <br /><span className="small faint">Made one with a password? It opens only in that browser. Anywhere else, use your recovery code.</span>
        </EmptyState>
        <Recover />
      </div>
    );
  }
  const pending = nest?.pendingMain;
  return (
    <div className="page x-nest">
      {error && <LoadError error={error} retry={retry} />}
      {pending && (
        <Callout tone="danger" icon="alert">
          <b>Someone is replacing this Nest's key with its recovery code.</b> It can finish on {new Date(nest.recoveryReadyAt * 1000).toLocaleString("en-GB")}. If this was not you, stop it now and make a new recovery code.{" "}
          <Button size="sm" variant="danger" loading={!!busy} onClick={() => void act({ title: "Stop the recovery", calls: [call(saved.nest as Address, nestAbi, "cancelRecovery")], done: "Your key stays." })}>Stop it</Button>
        </Callout>
      )}
      <header className="panel x-nest-head">
        <Qelvin pose={unlocked ? "happy" : "shield"} size={80} />
        <div className="stack">
          <Kicker tone="aurora">{unlocked ? "Unlocked" : "Locked"}</Kicker>
          <h1 className="h-lg">My Nest</h1>
          <CopyAddress address={saved.nest} chars={6} label="Copy my Nest's address" />
          <p className="muted small">{nest && !nest.deployed ? "It goes live on X Layer with your first mint or purchase. Do not send NFTs to it before that." : "Send NFTs or OKB on X Layer to this address. With some OKB in it, it pays its own gas."}</p>
          {!unlocked && <p className="muted small">Locked is normal. We ask for your {saved.how === "passkey" ? "fingerprint" : "password"} when you sell or send.</p>}
        </div>
        <div className="x-nest-stats">
          <Stat label="Balance" value={nest ? okb(nest.balance) : "…"} unit="OKB" />
          <Stat label="NFTs" value={data ? int(data.mine.length) : "…"} />
          <Stat label="Signed actions" value={nest ? int(nest.nonce) : "…"} />
        </div>
        <div className="row wrap-row x-nest-acts">
          <Button icon={unlocked ? "lock" : "unlock"} onClick={() => (unlocked ? lockNest() : setDialog("open-nest"))}>{unlocked ? "Lock" : "Unlock"}</Button>
          <Button icon="send" disabled={!nest?.balance} onClick={() => setModal("out")}>Take OKB out</Button>
        </div>
      </header>

      <section className="section" aria-labelledby="mine">
        <SectionHead id="mine" title="My NFTs" />
        {!data ? <div className="grid-cards">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} h={240} />)}</div> : data.mine.length ? (
          <div className="grid-cards">{data.mine.map(({ col, token }, i) => <NftCard key={col.address + token.id} col={col} token={token} index={i} price={data.live.find((l) => same(l.collection, col.address) && l.tokenId === token.id)?.price ?? null} />)}</div>
        ) : <EmptyState compact title="Empty for now" action={<a className="btn primary" href="#/">Mint one</a>} />}
      </section>

      {deployment?.chicks && !data?.places.some((c) => same(c.address, deployment.chicks)) && data?.mine.some(({ col, token }) => col.isGenesis && token.history === "unbroken") && !data.mine.some(({ col }) => same(col.address, deployment.chicks)) && (
        <Callout icon="clock">Your penguin is still Unbroken. Once it has been for a day, a free <a className="link" href={`#${colLink(deployment.chicks)}`}>chick</a> waits for you here. We add new holders once a day.</Callout>
      )}
      {!!data?.places.length && (
        <section className="section" aria-labelledby="places">
          <SectionHead id="places" title="You are on their list" />
          <ul className="x-places">
            {data.places.map((c) => (
              <li key={c.address}><a className="panel x-place" href={`#${colLink(c.address)}`}><CollectionAvatar col={c.address} /><b>{c.name}</b><span className="muted small">{c.terms.earlyPrice ? `${okb(c.terms.earlyPrice)} OKB` : "Free"} for you</span></a></li>
            ))}
          </ul>
        </section>
      )}

      {!!data?.made.length && (
        <section className="section" aria-labelledby="made">
          <SectionHead id="made" title="Collections you made" />
          <ul className="x-places">
            {data.made.map((c) => (
              <li key={c.address}><a className="panel x-place" href={`#${c.isSealed ? colLink(c.address) : "/create"}`}>{c.isSealed && <CollectionAvatar col={c.address} />}<b>{c.name}</b><span className="muted small">{c.isSealed ? `${int(c.totalMinted)} of ${int(c.maxSupply)} minted` : "Not finished"}</span></a></li>
            ))}
          </ul>
        </section>
      )}

      <section className="section" aria-labelledby="keys">
        <SectionHead id="keys" title="Your key and your recovery code" />
        <p className="muted x-keynote">{saved.how === "passkey" ? "Your key comes from your passkey. Nothing is stored here." : "Your key is stored in this browser, locked by your password."} If you lose it, your recovery code gives this Nest a new key after two days. You can stop that wait if it was not you.</p>
        <Button size="sm" onClick={() => setModal("code")} disabled={!nest?.deployed}>Make a new recovery code</Button>
        <details className="panel x-recover x-tech">
          <summary><Icon name="settings" /> Technical details</summary>
          <div className="stack loose">
            <div><b>Main key, ML-DSA-65</b><p className="mono small faint x-keyid">{nest?.main ?? saved.main}</p></div>
            <div><b>Recovery key, SLH-DSA-SHA2-128s</b><p className="small muted">Different mathematics, so a break in one does not open the other.</p><p className="mono small faint x-keyid">{nest?.recovery ?? saved.firstRecovery}</p></div>
            <div><Button size="sm" variant="danger-ghost" onClick={() => { if (confirm("Forget this Nest in this browser? You need your passkey or your recovery code to open it again.")) forgetNest(); }}>Forget this Nest on this device</Button></div>
          </div>
        </details>
      </section>
      <TakeOut open={modal === "out"} close={() => setModal(null)} />
      <NewCode open={modal === "code"} close={() => setModal(null)} />
    </div>
  );
}

function TakeOut({ open, close }: { open: boolean; close: () => void }) {
  const { nest, act, busy, wallet } = useApp();
  const [to, setTo] = useState("");
  const [text, setText] = useState("");
  const amount = parseEthInput(text);
  const tooMuch = !!amount && !!nest && amount > nest.balance;
  const bad = text ? ethInputError(text) ?? (tooMuch ? "More than the Nest holds" : null) : null;
  return (
    <Modal open={open} onClose={close} title="Take OKB out" footer={<><Button onClick={close}>Cancel</Button><Button variant="primary" loading={!!busy} disabled={!isAddress(to) || !amount || !!bad} onClick={() => { close(); void act({ title: "Take OKB out", calls: [{ to: to as Address, value: amount!, data: "0x" }], done: "Sent." }); }}>Send</Button></>}>
      <div className="stack loose">
        <Field label="To" error={to && !isAddress(to) ? "That is not an address" : null}>{(id) => <Input id={id} mono placeholder="0x…" value={to} onChange={(e) => setTo(e.target.value.trim())} data-autofocus />}</Field>
        {wallet && !to && <Button size="sm" variant="ghost" icon="wallet" onClick={() => setTo(wallet.address)}>Use my connected wallet</Button>}
        <Field label="Amount in OKB" hint={nest ? `You have ${okb(nest.balance, 6)}` : undefined} error={bad}>{(id, by) => <PriceInput id={id} aria-describedby={by} inputMode="decimal" placeholder="0.00" value={text} onChange={(e) => setText(e.target.value)} />}</Field>
      </div>
    </Modal>
  );
}

function NewCode({ open, close }: { open: boolean; close: () => void }) {
  const { saved, act, busy } = useApp();
  const [code, setCode] = useState("");
  useEffect(() => { if (open) setCode(newRecoveryCode()); }, [open]);
  const go = async () => {
    const id = await recoveryIdOf(recoverySecret(code));
    close();
    await act({ title: "Change the recovery code", calls: [call(saved!.nest as Address, nestAbi, "setRecoveryKey", [id])], done: "The old code no longer works." });
  };
  return (
    <Modal open={open} onClose={close} title="A new recovery code" footer={<><Button onClick={close}>Cancel</Button><Button variant="primary" loading={!!busy} onClick={() => void go()}>I saved it, use it</Button></>}>
      <div className="stack loose"><p>Save this one first. The old code stops working as soon as the change is confirmed.</p>{code && <RecoveryCode code={code} nest={saved!.nest} />}</div>
    </Modal>
  );
}

/** Bringing back a Nest whose key is gone: new key now, two days of waiting, then done. */
function Recover() {
  const { adopt, pay, tell, refresh } = useApp();
  const [nest, setNest] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState("");
  const [askPassword, setAskPassword] = useState(false);
  useEffect(() => void passkeysLikely().then((yes) => setAskPassword(!yes)), []);
  const draft = `qwaddle:recovering:${CHAIN_ID}:${nest.toLowerCase()}`;
  const readDraft = () => JSON.parse(localStorage.getItem(draft) ?? "null") as SavedNest | null;
  const { data: waiting } = useLoad(async () => {
    if (!isAddress(nest)) return null;
    const n = { address: nest as Address, abi: nestAbi } as const;
    const [pending, ready, main] = await Promise.all([reader.readContract({ ...n, functionName: "pendingMainKey" }), reader.readContract({ ...n, functionName: "recoveryReadyAt" }), reader.readContract({ ...n, functionName: "mainKey" })]);
    const mine = readDraft();
    // Anyone may send the last step, and a page can close too early. The new key is then in place already.
    if (mine && mine.main === main) return { done: true, mine: true, ready: 0 };
    return /^0x0+$/.test(pending) ? null : { done: false, mine: mine?.main === pending, ready: Number(ready) };
  }, [nest], 15_000);

  const start = async () => {
    setBusy(true);
    try {
      const at = nest as Address;
      const secret = recoverySecret(code);
      const id = await recoveryIdOf(secret.slice());
      const n = { address: at, abi: nestAbi } as const;
      if ((await reader.readContract({ ...n, functionName: "recoveryKey" })) !== id) throw new Error("This code does not belong to that Nest");
      const mine = readDraft();
      if (mine && (await reader.readContract({ ...n, functionName: "pendingMainKey" })) === mine.main) throw new Error("This recovery is already on its way. Come back when the two days are over.");
      let main: Uint8Array;
      let how: Partial<SavedNest>;
      if (askPassword) {
        if (password.length < 10) throw new Error("Use at least 10 characters");
        main = randomSecret();
        how = { how: "password", box: await lockInBox(main, password) };
      } else {
        const made = await createPasskey(id, `Qwaddle Nest ${at.slice(0, 8)}`, at);
        main = made.secret;
        how = { how: "passkey", credential: made.credential };
      }
      const mainId = await mainIdOf(main);
      const digest = recoverDigest(CHAIN_ID, at, mainId, await reader.readContract({ ...n, functionName: "recoveryNonce" }));
      const { sig } = await signRecoveryWith(secret, digest);
      localStorage.setItem(draft, JSON.stringify({ nest: at, firstMain: mainId, firstRecovery: id, main: mainId, how: "passkey", ...how }));
      await pay("Start the recovery", { to: at, value: 0n, data: encodeFunctionData({ abi: nestAbi, functionName: "startRecovery", args: [mainId, sig] }) }, "Come back in two days to finish.");
    } catch (e) {
      if (e instanceof NoPrf) setAskPassword(true);
      else tell("err", "Recovery did not start", explain(e));
    } finally {
      setBusy(false);
    }
  };
  const finish = async () => {
    const s = readDraft();
    if (!s || !waiting?.mine) return tell("err", "The new key is not on this device", "Open this page on the device where you started the recovery.");
    const r = waiting.done || await pay("Finish the recovery", { to: nest as Address, value: 0n, data: encodeFunctionData({ abi: nestAbi, functionName: "finishRecovery" }) }, "Your Nest has its new key.");
    if (!r) return;
    try {
      if (s.how === "passkey") adopt(s, (await unlockWith((await usePasskey(s.credential)).secret)).publicKey);
      else save(CHAIN_ID, s);
    } catch (e) {
      return tell("err", "Your Nest has its new key, but it is not open yet", `${explain(e)} Press the button again.`);
    }
    localStorage.removeItem(draft); // only now that the key is kept elsewhere
    if (s.how === "password") location.reload();
    refresh();
  };
  return (
    <details className="panel x-recover">
      <summary><Icon name="refresh" /> I lost my key and have a recovery code</summary>
      <div className="stack loose">
        <Field label="Address of the Nest">{(id) => <Input id={id} mono placeholder="0x…" value={nest} onChange={(e) => setNest(e.target.value.trim())} />}</Field>
        {waiting ? (
          Date.now() / 1000 < waiting.ready
            ? <Callout icon="clock">Waiting until {new Date(waiting.ready * 1000).toLocaleString("en-GB")}. The old key can still stop it until then.</Callout>
            : waiting.mine ? <Button variant="primary" onClick={() => void finish()}>{waiting.done ? "Open it with the new key" : "Finish the recovery"}</Button>
              : <Callout icon="key">Another key is waiting to take over. Open this page on the device where the recovery was started.</Callout>
        ) : (
          <>
            <Field label="Recovery code">{(id) => <Input id={id} mono placeholder="XXXX-XXXX-…" value={code} onChange={(e) => setCode(e.target.value)} />}</Field>
            {!askPassword && <div><Button size="sm" variant="ghost" onClick={() => setAskPassword(true)}>Use a password, not a fingerprint</Button></div>}
            {askPassword && <Field label="Password for the new key" hint="At least 10 characters">{(id) => <Input id={id} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>}
            <Button variant="primary" loading={busy} disabled={!isAddress(nest) || !code} onClick={() => void start()}>Start: a new key now, ready in two days</Button>
          </>
        )}
      </div>
    </details>
  );
}
