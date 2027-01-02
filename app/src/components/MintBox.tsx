import { collectionAbi } from "@qwaddle/nest/abi";
import { useEffect, useRef, useState } from "react";
import type { Hex } from "viem";
import { explain, reader } from "../lib/chain";
import { explorerTx } from "../lib/config";
import { isZero, type Collection } from "../lib/data";
import { hasPass, mintCall, NO_PASS, type Pass } from "../lib/nest";
import { book, picture, tokenName } from "../lib/books";
import { door, isOpen, ownPlace, passFromInvite, passFromWallet } from "../lib/passes";
import { go, query } from "../router";
import { useApp, type Done } from "../state";
import { Button } from "./Button";
import { Input, Stepper } from "./Form";
import { Icon } from "./Icon";
import { colLink, int, itemLink, okbExact, TokenImg } from "./kit";
import { CARD_NEEDED, HatchedCard, MinterCard } from "./MinterCard";
import { Progress, Stat, Ticker } from "./parts";
import { Celebrate } from "./Qelvin";
import { ShareOnX } from "./Share";

interface Won { ids: number[]; signedIn?: number; hash: Hex }

export function MintBox({ col, className }: { col: Collection; className?: string }) {
  const { deployment, saved, act, wallet, connectWallet, openNest, busy, tell } = useApp();
  const t = col.terms;
  const state = door(col);
  const left = col.maxSupply - col.totalMinted - (col.reserve - col.reserveMinted);
  const [n, setN] = useState(1);
  const [invite, setInvite] = useState(() => query("invite") ?? sessionStorage.getItem("qwaddle:invite") ?? "");
  const [mine, setMine] = useState(0);
  const [spent, setSpent] = useState(false);
  const [place, setPlace] = useState<Pass | null>(null);
  const [won, setWon] = useState<Won | null>(null);
  const [checking, setChecking] = useState(false);
  // A wallet X Layer already counts as post-quantum needs no Nest.
  const own = wallet?.safe ? wallet.address : null;
  const me = own ?? saved?.nest;

  useEffect(() => void sessionStorage.setItem("qwaddle:invite", invite), [invite]);
  useEffect(() => {
    setPlace(null);
    if (!me) return setMine(0);
    ownPlace(col, me).then(setPlace, () => {});
    if (own) reader.readContract({ address: col.address, abi: collectionAbi, functionName: "passUsed", args: [own] }).then(setSpent, () => {});
    reader.readContract({ address: col.address, abi: collectionAbi, functionName: "mintedBy", args: [me] }).then((x) => setMine(Number(x)), () => {});
  }, [me, col.address, col.totalMinted]);

  const show = (r: Done | null) => {
    if (!r) return;
    const ids = r.logs
      .filter((l) => l.address.toLowerCase() === col.address.toLowerCase() && l.topics.length === 4 && isZero(l.topics[1]!))
      .map((l) => Number(BigInt(l.topics[3]!)));
    if (ids.length) setWon({ ids, signedIn: r.signedIn, hash: r.transactionHash });
  };
  const [drawn, setDrawn] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (won) box.current?.scrollIntoView({ block: "center", behavior: "smooth" }); }, [won]);
  const mint = async (pass: Pass, price: bigint) =>
    show(await act({
      title: `Mint ${n > 1 ? `${n} ` : ""}${col.name}`, calls: [mintCall(col.address, n, pass, price)], as: own ?? undefined,
      quiet: true, // the box below says it, with the picture
    }));
  const viaPass = async (get: (nest: Hex) => Promise<Pass>) => {
    setChecking(true);
    try {
      const nest = own ?? (await openNest())?.nest;
      if (nest) await mint(await get(nest), t.earlyPrice);
    } catch (e) {
      tell("err", "Could not use this pass", explain(e));
    } finally {
      setChecking(false);
    }
  };
  const viaWallet = () => viaPass(async (nest) => {
    const w = await connectWallet();
    if (!w) throw new Error("Cancelled.");
    return passFromWallet(col, nest, w);
  });
  const [passed, setPassed] = useState(hasPass);
  const [face, setFace] = useState("");
  const [upgraded, setUpgraded] = useState<"ask" | "no" | null>(null);
  const mineIsUpgraded = async () => {
    const w = await connectWallet().catch(() => null);
    if (w) setUpgraded(w.safe ? null : "no");
  };

  const room = Math.min(t.perAccount - mine, left);
  const working = !!busy || checking;
  // Such a wallet can use its own badge, once, at the early price when that is lower.
  // So can an account that is on the list under its own name.
  const pays = state !== "public" || t.earlyPrice < t.publicPrice;
  const ticket = !pays ? null : place ?? (own && wallet?.badge && !spent && isOpen(t.badgeStart) ? { ...NO_PASS, holder: own } : null);
  const price = state === "public" && !ticket ? t.publicPrice : t.earlyPrice;
  const label = (p: bigint) => (p ? `Mint for ${okbExact(p * BigInt(n))} OKB` : "Mint for free");
  const shown = state === "soon" && t.publicStart ? t.publicPrice : price;
  const early = isOpen(t.passStart) || isOpen(t.badgeStart);
  return (
    <div className={`panel ${className ?? ""}`}>
      <div className="hm-mint-stats">
        <Stat label={early && t.earlyPrice !== t.publicPrice ? "Early price" : "Price"} value={shown ? okbExact(shown) : "Free"} unit={shown ? "OKB" : undefined} />
        <Stat label="Minted" value={<Ticker value={col.totalMinted} />} unit={`/ ${int(col.maxSupply)}`} />
        <Stat label="Per person" value={int(t.perAccount)} />
      </div>
      <div className="hm-prog x-prog"><Progress value={col.totalMinted} max={col.maxSupply} label={`${col.name} minted`} /></div>
      {won ? (
        <div className="x-won" ref={box}>
          <Celebrate>{won.ids.slice(0, 3).map((id) => <Drawn key={id} col={col} id={id} onDrawn={id === won.ids[0] ? (name, url) => { setDrawn(name); setFace(url); } : undefined} />)}</Celebrate>
          <div className="x-won-txt">
            <b>{won.ids.length > 1 ? `${won.ids.length} are yours` : `#${won.ids[0]} is yours`}</b>
            {!drawn && <span role="status">Its picture comes from the next block. Drawing it…</span>}
            {drawn && drawn !== `${col.name} #${won.ids[0]}` && <span>{drawn}</span>}
            <span>
              {won.signedIn !== undefined ? `Signed on your device in ${Math.max(1, Math.round(won.signedIn))} ms, checked by X Layer. ` : "Minted by your post-quantum wallet. "}
              {explorerTx(won.hash) && <a className="link" href={explorerTx(won.hash)!} target="_blank" rel="noreferrer noopener">Transaction <Icon name="ext" size="sm" /></a>}
            </span>
            {col.isGenesis && deployment?.chicks && <span>Keep it in your Nest for a day and a free <a className="link" href={`#${colLink(deployment.chicks)}`}>chick</a> hatches for you. You find it in My Nest.</span>}
            <div className="row wrap-row">
              <Button size="sm" variant="primary" onClick={() => go(itemLink(col.address, won.ids[0]!))}>See my NFT</Button>
              <ShareOnX text={`I just minted ${col.name} #${won.ids[0]}. A stolen wallet key can't move it: X Layer itself checks a quantum-safe signature instead.`} path={itemLink(col.address, won.ids[0]!)} />
            </div>
            {col.isGenesis && face && <HatchedCard url={face} id={won.ids[0]!} />}
          </div>
        </div>
      ) : left <= 0 ? (
        <p className="hm-mint-closed"><b>Sold out.</b> Find one below, sold by its owner.</p>
      ) : state === "closed" || state === "soon" ? (
        <p className="hm-mint-closed"><b>Not open yet.</b> {state === "soon" && `Opens ${when(col)}.`}</p>
      ) : room <= 0 ? (
        <p className="hm-mint-closed"><b>You have your share.</b> This account already minted {int(mine)}.</p>
      ) : col.isGenesis && CARD_NEEDED && !passed ? (
        <MinterCard onPass={() => setPassed(true)} />
      ) : (
        <div className="stack">
          {(state === "public" || ticket) && (
            <div className="hm-mint-btns">
              {room > 1 && <Stepper value={n} onChange={setN} max={room} />}
              <Button className="grow" variant="primary" size="lg" icon={me ? undefined : "shield"} loading={working} onClick={() => void mint(ticket ?? NO_PASS, price)}>{label(price)}</Button>
            </div>
          )}
          {early && !ticket && (state !== "public" || t.earlyPrice < t.publicPrice) && (
            <>
              <form className="x-invite" onSubmit={(e) => { e.preventDefault(); void viaPass((nest) => passFromInvite(col, nest, invite)); }}>
                <Input aria-label="Invite code" placeholder="Invite code" value={invite} onChange={(e) => setInvite(e.target.value)} mono />
                <Button type="submit" variant={state === "public" ? "secondary" : "primary"} loading={working} disabled={!invite.trim()}>Mint</Button>
              </form>
              <Button block loading={working} icon="wallet" onClick={() => void viaWallet()}>
                {isOpen(t.badgeStart) ? "I hold a PQSBT or I am on the list" : "My wallet is on the list"}{state === "public" ? `: ${t.earlyPrice ? `${okbExact(t.earlyPrice)} OKB` : "free"}` : ""}
              </Button>
              <p className="hint">Your wallet only signs a message that names your Nest. {state !== "public" && t.publicStart ? `Everyone else: ${when(col, true)}.` : ""}</p>
            </>
          )}
          {place && ticket && <p className="hint">You are on this collection's list, so this place is yours{state === "public" ? " at the early price" : ""}.</p>}
          {!me && <p className="hint">New here? You make a key with your fingerprint on the way. No wallet needed{price ? "" : ", and we pay the gas"}.</p>}
          {!me && !upgraded && <Button block size="sm" icon="shield" onClick={() => setUpgraded("ask")}>Use my OKX post-quantum account</Button>}
          {!me && upgraded && (
            <div className="x-okx">
              <b>{upgraded === "no" ? "This wallet still has its old key" : "Already upgraded in OKX Wallet?"}</b>
              <p className="small muted">{upgraded === "no" ? "Upgrade it to post-quantum in OKX Wallet first, or open a Nest here now. It takes a minute." : "Connect it and mint straight to it, no Nest needed. We ask X Layer's own register whether its old key is off."}</p>
              <div className="row wrap-row">
                <Button size="sm" variant="primary" icon="wallet" onClick={() => void mineIsUpgraded()}>{upgraded === "no" ? "Check another wallet" : "Connect it"}</Button>
                <Button size="sm" variant="ghost" onClick={() => setUpgraded(null)}>Not now</Button>
              </div>
            </div>
          )}

        </div>
      )}
    </div>
  );
}

const when = (col: Collection, pub = false) => {
  const t = col.terms;
  const at = pub ? t.publicStart : Math.min(...[t.passStart, t.badgeStart, t.publicStart].filter(Boolean));
  return new Date(at * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};

/** A fresh mint: an egg until its block is in, then the art. */
function Drawn({ col, id, onDrawn }: { col: Collection; id: number; onDrawn?: (name: string, picture: string) => void }) {
  const [art, setArt] = useState<{ seed: Hex; slot: number } | null>(null);
  const { refresh } = useApp();
  useEffect(() => {
    if (art) return;
    const timer = window.setInterval(async () => {
      const [tk] = await reader.readContract({ address: col.address, abi: collectionAbi, functionName: "tokens", args: [BigInt(id), BigInt(id)] }).catch(() => []);
      if (tk && !isZero(tk.seed)) {
        setArt({ seed: tk.seed, slot: tk.slot });
        refresh();
        onDrawn?.(tokenName(col.name, id, await book(col.address).catch(() => undefined), tk.seed ? tk : undefined), (await picture(col.address, tk).catch(() => null)) ?? "");
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [art, id, col.address, refresh]);
  return <a href={`#${itemLink(col.address, id)}`} className="x-drawn"><TokenImg col={col.address} token={{ id, seed: art?.seed ?? null, slot: art?.slot ?? 0 }} /></a>;
}
