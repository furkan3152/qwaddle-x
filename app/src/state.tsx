import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Call } from "@qwaddle/nest";
import type { Address, Hex, TransactionReceipt } from "viem";
import { connect, explain, findWallets, getDeployment, reader, waitFor, type Wallet, type WalletOption } from "./lib/chain";
import { CHAIN_ID, type Deployment } from "./lib/config";
import { hasBadge, holderKind, nestInfo, same, type Holder, type NestInfo } from "./lib/data";
import { forget, loadSaved, lock, openBox, save, unlockWith, usePasskey, type SavedNest } from "./lib/keys";
import { gasPayer, passRefused, prepare, prepareSelfPaid, sendFrom, sponsor, type Transaction } from "./lib/nest";
import { okb } from "./lib/money";

export interface Toast {
  id: number;
  title: string;
  kind: "pending" | "ok" | "err";
  detail?: string;
  /** 0 signing, 1 sending, 2 waiting for the block. */
  step: number;
  hash?: Hex;
}

interface Doing {
  title: string;
  /** What to do, or how to work it out once the Nest is known. */
  calls: Call[] | ((nest: Address) => Call[] | Promise<Call[]>);
  done?: string;
  /** Act as this wallet instead: one that X Layer counts as post-quantum, holding the NFT itself. */
  as?: Address;
  /** Sign with exactly this Nest nonce, so a step that already happened is refused, not repeated. */
  nonce?: bigint;
  /** Say nothing when it worked: the page shows it. */
  quiet?: boolean;
}
/** A confirmed action, and how long this device took to sign it. */
export type Done = TransactionReceipt & { signedIn?: number };

export interface ConnectedWallet extends Wallet {
  kind: Holder;
  /** It can hold, mint and sell here without a Nest. */
  safe: boolean;
  badge: boolean;
}

interface App {
  deployment: Deployment | null;
  deploymentError: string | null;
  /** This browser's Nest, if it has one. */
  saved: SavedNest | null;
  nest: NestInfo | null;
  unlocked: boolean;
  adopt: (s: SavedNest, publicKey: Hex) => void;
  unlock: (password?: string) => Promise<void>;
  lockNest: () => void;
  forgetNest: () => void;
  wallet: ConnectedWallet | null;
  connectWallet: () => Promise<ConnectedWallet | null>;
  /** Opens or unlocks the Nest and resolves once its key is ready; null if the visitor closed the dialog. */
  openNest: () => Promise<SavedNest | null>;
  disconnectWallet: () => void;
  /** Signs with the Nest's key and sends, opening the Nest first if need be. Null if it did not go through. */
  act: (d: Doing) => Promise<Done | null>;
  /** An ordinary transaction from the connected wallet. */
  pay: (title: string, tx: Transaction, done?: string) => Promise<Done | null>;
  busy: string | null;
  toasts: Toast[];
  dismiss: (id: number) => void;
  tell: (kind: "ok" | "err", title: string, detail?: string) => void;
  /** Goes up after every confirmed action, so pages know to read again. */
  version: number;
  refresh: () => void;
  /** Dialogs any page can open. */
  dialog: "open-nest" | "pick-wallet" | null;
  setDialog: (d: App["dialog"]) => void;
  walletOptions: WalletOption[];
  pickWallet: (o: WalletOption | null) => void;
}

const Ctx = createContext<App | null>(null);
export const useApp = () => useContext(Ctx)!;

const LOCK_AFTER = 30 * 60_000;

export function AppProvider({ children }: { children: ReactNode }) {
  const [deployment, setDeployment] = useState<Deployment | null>(null);
  const [deploymentError, setDeploymentError] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedNest | null>(() => loadSaved(CHAIN_ID));
  const [nest, setNest] = useState<NestInfo | null>(null);
  const [publicKey, setPublicKey] = useState<Hex | null>(null);
  const [wallet, setWallet] = useState<App["wallet"]>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [version, setVersion] = useState(0);
  const [dialog, showDialog] = useState<App["dialog"]>(null);
  // The same as the two states above, but never stale: a long job such as a launch started before the Nest was open.
  const session = useRef<{ saved: SavedNest | null; pk: Hex | null }>({ saved, pk: null });
  const hold = useCallback((s: SavedNest | null, pk: Hex | null) => {
    session.current = { saved: s, pk };
    setSaved(s);
    setPublicKey(pk);
  }, []);
  const opening = useRef<((r: { saved: SavedNest; pk: Hex } | null) => void) | null>(null);
  const opened = (r: { saved: SavedNest; pk: Hex } | null) => { opening.current?.(r); opening.current = null; };
  const setDialog = useCallback((d: App["dialog"]) => {
    showDialog(d);
    if (!d) opened(null);
  }, []);
  const [walletOptions, setWalletOptions] = useState<WalletOption[]>([]);
  const picking = useRef<((o: WalletOption | null) => void) | null>(null);
  const seq = useRef(0);

  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const patch = (id: number, t: Partial<Toast>) => setToasts((all) => all.map((x) => (x.id === id ? { ...x, ...t } : x)));
  const dismiss = useCallback((id: number) => setToasts((all) => all.filter((x) => x.id !== id)), []);
  const push = useCallback((t: Omit<Toast, "id">) => {
    const id = ++seq.current;
    setToasts((all) => [...all.slice(-3), { ...t, id }]);
    return id;
  }, []);
  const finish = useCallback((id: number, t: Partial<Toast>) => {
    patch(id, t);
    window.setTimeout(() => dismiss(id), t.kind === "err" ? 12_000 : 6_000);
  }, [dismiss]);
  const tell = useCallback((kind: "ok" | "err", title: string, detail?: string) => finish(push({ kind, title, detail, step: 0 }), { kind }), [finish, push]);

  useEffect(() => {
    getDeployment().then(setDeployment, (e) => setDeploymentError(explain(e)));
  }, []);

  useEffect(() => {
    if (!saved || !deployment) return setNest(null);
    let live = true;
    // Read again now and then: a sale or a recovery can happen without this browser doing anything.
    const read = () => !document.hidden && nestInfo(saved.nest, { main: saved.firstMain, recovery: saved.firstRecovery }).then((n) => live && setNest(n), () => {});
    void read();
    const timer = window.setInterval(read, 15_000);
    return () => { live = false; window.clearInterval(timer); };
  }, [saved, deployment, version]);

  // The key does not stay in memory forever on an idle tab.
  useEffect(() => {
    if (!publicKey) return;
    const id = window.setTimeout(() => { void lock(); hold(session.current.saved, null); }, LOCK_AFTER);
    return () => window.clearTimeout(id);
  }, [publicKey, version]);

  // Another tab may open, change or forget the Nest while this one is showing.
  useEffect(() => {
    const changed = () => {
      const now = loadSaved(CHAIN_ID);
      if (now?.nest === session.current.saved?.nest && now?.main === session.current.saved?.main) return;
      void lock();
      hold(now, null);
    };
    addEventListener("storage", changed);
    return () => removeEventListener("storage", changed);
  }, [hold]);

  const adopt = useCallback((s: SavedNest, pk: Hex) => {
    // A password Nest's only key is what this browser stored, so nothing may be written over it.
    const there = loadSaved(CHAIN_ID);
    if (there?.box && !same(there.nest, s.nest)) {
      hold(there, null);
      throw new Error("This browser already has a Nest, opened in another tab. We kept that one.");
    }
    save(CHAIN_ID, s);
    hold(s, pk);
    opened({ saved: s, pk });
  }, []);

  const unlock = useCallback(async (password?: string): Promise<Hex> => {
    const { saved } = session.current;
    if (!saved) throw new Error("No Nest in this browser");
    const secret = saved.how === "passkey" ? (await usePasskey(saved.credential)).secret : await openBox(saved.box!, password ?? "");
    const k = await unlockWith(secret);
    if (k.id !== saved.main) {
      await lock();
      throw new Error("That key does not belong to this Nest");
    }
    hold(saved, k.publicKey);
    opened({ saved, pk: k.publicKey });
    return k.publicKey;
  }, []);

  /** The Nest and its key, asking for whatever is missing. */
  const ready = useCallback(async (): Promise<{ saved: SavedNest; pk: Hex } | null> => {
    const { saved, pk } = session.current;
    if (saved && pk) return { saved, pk };
    if (saved?.how === "passkey") return { saved, pk: await unlock() };
    return new Promise((res) => {
      opening.current = res;
      showDialog("open-nest");
    });
  }, [unlock]);

  const connectWallet = useCallback(async (): Promise<ConnectedWallet | null> => {
    if (wallet) return wallet;
    const options = await findWallets();
    setWalletOptions(options);
    let choice: WalletOption | null = options.length === 1 ? options[0]! : null;
    if (!choice) {
      choice = await new Promise<WalletOption | null>((res) => {
        picking.current = res;
        showDialog("pick-wallet");
      });
      showDialog(null);
    }
    if (!choice) return null;
    const w = await connect(choice);
    const [kind, badge] = await Promise.all([holderKind(w.address), hasBadge(w.address)]);
    const full = { ...w, kind, safe: kind !== "ordinary", badge };
    setWallet(full);
    return full;
  }, [wallet]);

  useEffect(() => {
    const p = wallet?.provider as { on?: (e: string, f: (a: Address[]) => void) => void; removeListener?: (e: string, f: (a: Address[]) => void) => void } | undefined;
    const gone = () => setWallet(null);
    p?.on?.("accountsChanged", gone);
    return () => p?.removeListener?.("accountsChanged", gone);
  }, [wallet?.provider]);

  const follow = useCallback(async (id: number, hash: Hex, done?: string, quiet?: boolean) => {
    patch(id, { step: 2, hash });
    const receipt = await waitFor(hash);
    if (quiet) dismiss(id);
    else finish(id, { kind: "ok", detail: done });
    refresh();
    return receipt;
  }, [finish, refresh, dismiss]);

  const act = useCallback(async ({ title, calls, done, as, nonce, quiet }: Doing): Promise<Done | null> => {
    let id = 0;
    try {
      if (as) {
        const w = await connectWallet();
        if (!w || !same(w.address, as)) throw new Error("Connect the wallet that holds it.");
        id = push({ title, kind: "pending", step: 1, detail: "Confirm in your wallet" });
        setBusy(title);
        let last: Done | null = null;
        for (const c of typeof calls === "function" ? await calls(as) : calls) {
          last = await waitFor(await sendFrom(w, { to: c.to, data: c.data, value: c.value }));
        }
        if (quiet) dismiss(id);
        else finish(id, { kind: "ok", detail: done, hash: last?.transactionHash });
        refresh();
        return last;
      }

      const me = await ready();
      if (!me) return null;
      id = push({ title, kind: "pending", step: 0, detail: "Signing with your quantum-safe key" });
      setBusy(title);
      const batch = typeof calls === "function" ? await calls(me.saved.nest) : calls;
      const value = batch.reduce((s, c) => s + c.value, 0n);
      const { tx, signedIn } = await prepare(me.saved, me.pk, batch, nonce);
      const sent = (hash: Hex, ms = signedIn) => follow(id, hash, done, quiet).then((r) => ({ ...r, signedIn: ms }));
      patch(id, { step: 1, detail: "Signed. Sending it to X Layer" });

      // 1. Our server pays, for actions that move no OKB.
      let refused = "";
      if (value === 0n) {
        const slow = window.setTimeout(() => patch(id, { detail: "Our gas server is waking up. This can take up to a minute." }), 5_000);
        const free = await sponsor(tx).finally(() => window.clearTimeout(slow));
        if ("hash" in free) return await sent(free.hash);
        refused = free.refused;
        if (passRefused(refused)) throw new Error(refused);
      }
      // 2. The Nest pays from its own OKB, still without any wallet.
      let missing = 0n;
      const [balance, payer] = await Promise.all([reader.getBalance({ address: me.saved.nest }), gasPayer()]);
      if (payer && balance > value) {
        const own = await prepareSelfPaid(me.saved, me.pk, batch, payer, nonce);
        missing = value + own.fee > balance ? value + own.fee - balance : 0n;
        if (!missing) {
          patch(id, { detail: `Your Nest pays the gas itself: ${okb(own.fee, 6)} OKB` });
          const r = await sponsor(own.tx);
          if ("hash" in r) return await sent(r.hash, own.signedIn);
          refused = r.refused || refused;
        }
      }
      if (balance <= value) missing = value - balance;
      // 3. An ordinary wallet pays. It cannot change what was signed.
      patch(id, { detail: [refused, "Your wallet pays the gas. It cannot change what you signed."].filter(Boolean).join(" ") });
      const w = await connectWallet();
      if (!w) throw new Error(missing > 0n ? `Nothing was sent. Your Nest needs about ${okb(missing, 6)} OKB more, or a wallet that pays.` : "Nothing was sent. Your Nest is safe; try again in a while, or with a wallet that pays the gas.");
      return await sent(await sendFrom(w, { ...tx, value: value > balance ? value - balance : 0n }));
    } catch (e) {
      const detail = explain(e);
      if (id) finish(id, { kind: "err", detail });
      else if (detail !== "Cancelled.") tell("err", title, detail);
      return null;
    } finally {
      setBusy(null);
    }
  }, [ready, push, follow, finish, dismiss, connectWallet, refresh, tell]);

  const pay = useCallback(async (title: string, tx: Transaction, done?: string) => {
    const id = push({ title, kind: "pending", step: 1, detail: "Sending it to X Layer" });
    setBusy(title);
    try {
      if (!tx.value) {
        const free = await sponsor(tx);
        if ("hash" in free) return await follow(id, free.hash, done);
      }
      patch(id, { detail: "Confirm in your wallet" });
      const w = await connectWallet();
      if (!w) throw new Error("Cancelled.");
      return await follow(id, await sendFrom(w, tx), done);
    } catch (e) {
      finish(id, { kind: "err", detail: explain(e) });
      return null;
    } finally {
      setBusy(null);
    }
  }, [push, follow, finish, connectWallet]);

  const value = useMemo<App>(() => ({
    deployment, deploymentError, saved, nest, unlocked: !!publicKey, adopt,
    unlock: async (p) => void (await unlock(p)),
    lockNest: () => { void lock(); hold(session.current.saved, null); },
    forgetNest: () => { void lock(); forget(CHAIN_ID); hold(null, null); },
    wallet, connectWallet, openNest: async () => (await ready().catch((e) => { tell("err", "Your Nest stayed locked", explain(e)); return null; }))?.saved ?? null, disconnectWallet: () => setWallet(null),
    act, pay, busy, toasts, dismiss, tell, version, refresh, dialog, setDialog, walletOptions,
    pickWallet: (o) => { picking.current?.(o); picking.current = null; },
  }), [deployment, deploymentError, saved, nest, publicKey, adopt, unlock, ready, setDialog, wallet, connectWallet, act, pay, busy, toasts, dismiss, tell, version, refresh, dialog, walletOptions]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
