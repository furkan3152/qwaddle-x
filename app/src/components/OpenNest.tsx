/**
 * Opening a Nest: make the key with a fingerprint (or a password where passkeys cannot do it), then
 * save the two lines that bring the Nest back. Nothing is sent to the chain here: the Nest is
 * deployed by its first action.
 */
import { useEffect, useState, type FormEvent } from "react";
import type { Hex } from "viem";
import { explain } from "../lib/chain";
import { CHAIN_ID } from "../lib/config";
import { nestAddress, nestInfo } from "../lib/data";
import {
  createPasskey, lockInBox, newRecoveryCode, NoPrf, passkeysLikely, randomSecret, recoveryIdOf, recoverySecret, unlockWith, usePasskey, type SavedNest,
} from "../lib/keys";
import { useApp } from "../state";
import { Button } from "./Button";
import { Callout } from "./Feedback";
import { Checkbox, Field, Input } from "./Form";
import { Icon } from "./Icon";
import { Modal } from "./Overlay";
import { Qelvin } from "./Qelvin";

type Step = "start" | "code" | "password" | "unlock";

export function RecoveryCode({ code, nest }: { code: string; nest: string }) {
  const text = `Nest address: ${nest}\nRecovery code: ${code}`;
  const [copied, setCopied] = useState(false);
  const file = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([`Qwaddle, X Layer (chain ${CHAIN_ID})\n\n${text}\n\nIf you lose your device: open the site, My Nest, "I lost my key", and enter both.\nYour Nest gets a new key after two days. Keep this offline. Anyone who has it can start that wait.\n`], { type: "text/plain" }));
    a.download = "qwaddle-recovery-code.txt";
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div className="stack">
      <div className="x-nestline"><span className="muted small">Nest address</span><span className="mono small">{nest}</span></div>
      <div className="x-code mono" aria-label="Recovery code">{code.split("-").map((g, i) => <span key={i}>{g}</span>)}</div>
      <div className="row">
        <Button size="sm" icon="copy" onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}>{copied ? "Copied" : "Copy"}</Button>
        <Button size="sm" icon="download" onClick={file}>Save as a file</Button>
      </div>
    </div>
  );
}

export function OpenNestDialog() {
  const { dialog, setDialog, saved, unlock, adopt, unlocked, tell } = useApp();
  const open = dialog === "open-nest";
  const [step, setStep] = useState<Step>("start");
  const [code, setCode] = useState("");
  const [kept, setKept] = useState(false);
  const [recovery, setRecovery] = useState<Promise<Hex> | null>(null);
  const [made, setMade] = useState<{ nest: SavedNest; publicKey: Hex } | null>(null);
  const [passkey, setPasskey] = useState(true);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep(saved ? "unlock" : "start");
    setError(null);
    setPassword("");
    setKept(false);
    setMade(null);
    if (!saved) {
      const c = newRecoveryCode();
      setCode(c);
      setRecovery(recoveryIdOf(recoverySecret(c))); // takes a second, so it starts before anyone presses a button
    }
    void passkeysLikely().then(setPasskey);
  }, [open, saved]);

  const close = () => setDialog(null);
  const attempt = async (f: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await f();
    } catch (e) {
      if (e instanceof NoPrf) {
        setPasskey(false);
        setStep("password");
        setError("This device's passkeys cannot make a Nest key. A password works just as well.");
      } else setError(explain(e));
    } finally {
      setBusy(false);
    }
  };

  const settle = async (secret: Uint8Array, recoveryId: Hex, how: Partial<SavedNest>, known?: Hex | null) => {
    const k = await unlockWith(secret);
    const nest = known ?? (await nestAddress(k.id, recoveryId));
    if ((await nestInfo(nest, { main: k.id, recovery: recoveryId })).main !== k.id) throw new Error("This key no longer opens its Nest: a recovery replaced it. Use the newer key.");
    return { nest: { nest, firstMain: k.id, firstRecovery: recoveryId, main: k.id, how: "passkey", ...how } as SavedNest, publicKey: k.publicKey };
  };
  const finish = (m: { nest: SavedNest; publicKey: Hex }) => { adopt(m.nest, m.publicKey); close(); };

  const withPasskey = () => attempt(async () => {
    const id = await recovery!;
    const key = await createPasskey(id, `Qwaddle Nest ${new Date().toISOString().slice(0, 10)}`);
    setMade(await settle(key.secret, id, { how: "passkey", credential: key.credential }));
    setStep("code");
  });

  const withPassword = (e: FormEvent) => {
    e.preventDefault();
    void attempt(async () => {
      if (password.length < 10) throw new Error("Use at least 10 characters");
      const secret = randomSecret();
      const box = await lockInBox(secret, password);
      setMade(await settle(secret, await recovery!, { how: "password", box }));
      setStep("code");
    });
  };

  const again = () => attempt(async () => {
    const got = await usePasskey();
    if (!got.recoveryId) throw new Error("That passkey was not made by Qwaddle");
    finish(await settle(got.secret, got.recoveryId, { how: "passkey", credential: got.credential }, got.nest));
    tell("ok", "Your Nest is open", "Do you still have its recovery code? If not, make a new one in My Nest.");
  });

  const reopen = (e?: FormEvent) => {
    e?.preventDefault();
    void attempt(async () => { await unlock(password); close(); });
  };

  const problem = error && <Callout tone="danger" icon="alert">{error}</Callout>;

  if (step === "unlock" && saved) {
    return (
      <Modal open={open} onClose={close} title={unlocked ? "Your Nest is open" : "Unlock your Nest"} dismissible={!busy}>
        <form className="stack loose" onSubmit={reopen}>
          <div className="row loose"><Qelvin pose="shield" size={80} /><p className="muted">Your key stays on this device. It locks by itself after 30 quiet minutes.</p></div>
          {saved.how === "password" && (
            <Field label="Password">{(id) => <Input id={id} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} data-autofocus />}</Field>
          )}
          {problem}
          <Button type="submit" variant="primary" block loading={busy} icon="unlock" data-autofocus={saved.how === "passkey" || undefined}>{saved.how === "passkey" ? "Unlock with your passkey" : "Unlock"}</Button>
        </form>
      </Modal>
    );
  }

  return (
    <Modal open={open} onClose={close} title={step === "code" ? "Save these two lines" : step === "password" ? "Choose a password" : "Your NFT needs a home"} dismissible={!busy && step !== "code"}>
      {step === "start" && (
        <div className="stack loose">
          <div className="row loose">
            <Qelvin pose="wave" size={80} />
            <p>A <b>Nest</b> is your own account on X Layer. It opens with your fingerprint or a password, not with a wallet.</p>
          </div>
          <ul className="x-list">
            <li><Icon name="check" /> Two short steps, then you go on where you were</li>
            <li><Icon name="check" /> No wallet and no seed phrase</li>
            <li><Icon name="check" /> If you lose this device, a recovery code brings you back</li>
            <li><Icon name="check" /> We never see your key</li>
          </ul>
          {problem}
          <Button variant="primary" block onClick={() => (passkey ? void withPasskey() : setStep("password"))} loading={busy} icon="shield" data-autofocus>Make my Nest</Button>
          {passkey && <Button variant="ghost" block disabled={busy} onClick={() => setStep("password")}>Use a password instead</Button>}
          {passkey && <Button variant="ghost" block onClick={() => void again()} disabled={busy} icon="key">I already have one on another device</Button>}
          <p className="hint">Its key is ML-DSA-65, a public standard built to resist quantum computers. X Layer checks every signature.</p>
        </div>
      )}
      {step === "password" && (
        <form className="stack loose" onSubmit={withPassword}>
          <p>The password locks your key inside this browser. It opens your Nest only here. Anywhere else, use the recovery code you get next.</p>
          <Field label="Password" hint="At least 10 characters">{(id, by) => <Input id={id} aria-describedby={by} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} data-autofocus />}</Field>
          {problem}
          <Button type="submit" variant="primary" block loading={busy} icon="lock">Create the key</Button>
        </form>
      )}
      {step === "code" && made && (
        <div className="stack loose">
          <p>If you lose this device, these two lines bring your Nest back after two days. We cannot show the code again.</p>
          <RecoveryCode code={code} nest={made.nest.nest} />
          {problem}
          <Checkbox checked={kept} onChange={setKept}>I saved both somewhere safe, not only on this device</Checkbox>
          <Button variant="primary" block disabled={!kept} icon="arrow" onClick={() => void attempt(async () => finish(made))}>Continue</Button>
        </div>
      )}
    </Modal>
  );
}

export function WalletPicker() {
  const { dialog, walletOptions, pickWallet } = useApp();
  return (
    <Modal open={dialog === "pick-wallet"} onClose={() => pickWallet(null)} title="Choose a wallet" size="sm">
      <div className="stack">
        <p className="muted">It only pays: gas, or the price of what you buy. It never controls your Nest.</p>
        {walletOptions.map((w) => (
          <button key={w.id} type="button" className="menu-item x-wallet" onClick={() => pickWallet(w)}>
            {w.icon ? <img src={w.icon} alt="" width={28} height={28} /> : <Icon name="wallet" />} {w.name}
          </button>
        ))}
        {!walletOptions.length && (
          <Callout icon="wallet">No wallet found in this browser. On a phone, open this page inside OKX Wallet's browser. <a href="https://web3.okx.com/download" target="_blank" rel="noreferrer noopener">Get OKX Wallet</a></Callout>
        )}
      </div>
    </Modal>
  );
}
