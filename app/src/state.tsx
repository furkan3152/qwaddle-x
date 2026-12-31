import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Call } from "@qwaddle/nest";
import type { Address, Hex, TransactionReceipt } from "viem";
import { connect, explain, findWallets, getDeployment, waitFor, type Wallet, type WalletOption } from "./lib/chain";
import { CHAIN_ID, type Deployment } from "./lib/config";
import { hasBadge, holderKind, nestInfo, type NestInfo } from "./lib/data";
import { forget, loadSaved, lock, openBox, save, unlockWith, usePasskey, type SavedNest } from "./lib/keys";
import { prepare, sendFrom, sponsor, type Transaction } from "./lib/nest";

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
  calls: Call[];
  value?: bigint;
  done?: string;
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
  wallet: (Wallet & { upgraded: boolean; badge: boolean }) | null;
  connectWallet: () => Promise<Wallet | null>;
  disconnectWallet: () => void;
  /** Signs with the Nest's key and sends. Resolves to null if it did not go through. */
  act: (d: Doing) => Promise<TransactionReceipt | null>;
  /** An ordinary transaction from the connected wallet. */
  pay: (title: string, tx: Transaction, done?: string) => Promise<TransactionReceipt | null>;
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
  const [dialog, setDialog] = useState<App["dialog"]>(null);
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
    const id = window.setTimeout(() => { void lock(); setPublicKey(null); }, LOCK_AFTER);
    return () => window.clearTimeout(id);
  }, [publicKey, version]);

  const adopt = useCallback((s: SavedNest, pk: Hex) => {
    save(CHAIN_ID, s);
    setSaved(s);
    setPublicKey(pk);
  }, []);

  const unlock = useCallback(async (password?: string): Promise<Hex> => {
    if (!saved) throw new Error("No Nest in this browser");
    const secret = saved.how === "passkey" ? (await usePasskey(saved.credential)).secret : await openBox(saved.box!, password ?? "");
    const k = await unlockWith(secret);
    if (k.id !== saved.main) {
      await lock();
      throw new Error("That key does not belong to this Nest");
    }
    setPublicKey(k.publicKey);
    return k.publicKey;
  }, [saved]);

  const connectWallet = useCallback(async (): Promise<Wallet | null> => {
    if (wallet) return wallet;
    const options = await findWallets();
    setWalletOptions(options);
    let choice: WalletOption | null = options.length === 1 ? options[0]! : null;
    if (!choice) {
      choice = await new Promise<WalletOption | null>((res) => {
        picking.current = res;
        setDialog("pick-wallet");
      });
      setDialog(null);
    }
    if (!choice) return null;
    const w = await connect(choice);
    setWallet({ ...w, upgraded: false, badge: false });
    void Promise.all([holderKind(w.address), hasBadge(w.address)]).then(
      ([k, badge]) => setWallet((cur) => (cur?.address === w.address ? { ...w, upgraded: k === "upgraded", badge } : cur)), () => {});
    return w;
  }, [wallet]);

  useEffect(() => {
    const p = wallet?.provider as { on?: (e: string, f: (a: Address[]) => void) => void; removeListener?: (e: string, f: (a: Address[]) => void) => void } | undefined;
    const gone = () => setWallet(null);
    p?.on?.("accountsChanged", gone);
    return () => p?.removeListener?.("accountsChanged", gone);
  }, [wallet?.provider]);

  const follow = useCallback(async (id: number, hash: Hex, done?: string) => {
    patch(id, { step: 2, hash });
    const receipt = await waitFor(hash);
    finish(id, { kind: "ok", detail: done });
    refresh();
    return receipt;
  }, [finish, refresh]);

  const act = useCallback(async ({ title, calls, value = 0n, done }: Doing) => {
    if (!saved) {
      setDialog("open-nest");
      return null;
    }
    const id = push({ title, kind: "pending", step: 0, detail: "Signing with your ML-DSA-65 key" });
    setBusy(title);
    try {
      let pk = publicKey;
      if (!pk) {
        if (saved.how === "password") {
          dismiss(id);
          setDialog("open-nest");
          return null;
        }
        pk = await unlock();
      }
      const { tx } = await prepare(saved, pk, calls, value);
      patch(id, { step: 1, detail: "Signed. Sending it to X Layer" });
      const free = await sponsor(tx);
      if ("hash" in free) return await follow(id, free.hash, done);
      patch(id, { detail: free.refused || "Your wallet pays the gas. It cannot change what you signed." });
      const w = await connectWallet();
      if (!w) throw new Error("Cancelled.");
      return await follow(id, await sendFrom(w, tx), done);
    } catch (e) {
      finish(id, { kind: "err", detail: explain(e) });
      return null;
    } finally {
      setBusy(null);
    }
  }, [saved, publicKey, unlock, push, dismiss, follow, finish, connectWallet]);

  const pay = useCallback(async (title: string, tx: Transaction, done?: string) => {
    const id = push({ title, kind: "pending", step: 1, detail: "Confirm in your wallet" });
    setBusy(title);
    try {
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
    lockNest: () => { void lock(); setPublicKey(null); },
    forgetNest: () => { void lock(); forget(CHAIN_ID); setPublicKey(null); setSaved(null); },
    wallet, connectWallet, disconnectWallet: () => setWallet(null),
    act, pay, busy, toasts, dismiss, tell, version, refresh, dialog, setDialog, walletOptions,
    pickWallet: (o) => { picking.current?.(o); picking.current = null; },
  }), [deployment, deploymentError, saved, nest, publicKey, adopt, unlock, wallet, connectWallet, act, pay, busy, toasts, dismiss, tell, version, refresh, dialog, walletOptions]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
