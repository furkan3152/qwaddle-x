import { collectionAbi } from "@qwaddle/nest/abi";
import { encodeFunctionData } from "viem";
import { useEffect, useState } from "react";
import { reader } from "../lib/chain";
import { explain } from "../lib/chain";
import { hasBadge, type Collection } from "../lib/data";
import { mintCall, NO_PASS, type Pass } from "../lib/nest";
import { door, passFromInvite, passFromWallet } from "../lib/passes";
import { go, query } from "../router";
import { useApp } from "../state";
import { Button } from "./Button";
import { Progress, Stat, Ticker } from "./parts";
import { Celebrate } from "./Qelvin";
import { Input, Stepper } from "./Form";
import { int, itemLink, okbExact, TokenImg } from "./kit";

export function MintBox({ col, className }: { col: Collection; className?: string }) {
  const { saved, act, pay, setDialog, wallet, connectWallet, busy, tell } = useApp();
  const state = door(col);
  const left = col.maxSupply - col.totalMinted - (col.reserve - col.reserveMinted);
  const [n, setN] = useState(1);
  const [invite, setInvite] = useState(() => query("invite") ?? sessionStorage.getItem("qwaddle:invite") ?? "");
  const [mine, setMine] = useState(0);
  const [won, setWon] = useState<number[] | null>(null);
  const [checking, setChecking] = useState(false);
  const me = saved?.nest;

  useEffect(() => void sessionStorage.setItem("qwaddle:invite", invite), [invite]);
  useEffect(() => {
    if (!me) return setMine(0);
    reader.readContract({ address: col.address, abi: collectionAbi, functionName: "mintedBy", args: [me] }).then((x) => setMine(Number(x)), () => {});
  }, [me, col.address, col.totalMinted]);

  const minted = (logs: readonly { address: string; topics: readonly string[] }[]) => {
    const ids = logs
      .filter((l) => l.address.toLowerCase() === col.address.toLowerCase() && l.topics.length === 4 && /^0x0+$/.test(l.topics[1]!))
      .map((l) => Number(BigInt(l.topics[3]!)));
    if (ids.length) setWon(ids);
  };

  const mint = async (pass: Pass) => {
    const r = await act({
      title: `Mint ${n > 1 ? `${n} ` : ""}${col.name}`, calls: [mintCall(col.address, n, pass, col.price)], value: col.price * BigInt(n),
      done: "It went straight into your Nest.",
    });
    if (r) minted(r.logs);
  };
  const viaPass = async (get: () => Promise<Pass>) => {
    setChecking(true);
    try {
      await mint(await get());
    } catch (e) {
      tell("err", "Could not use this pass", explain(e));
    } finally {
      setChecking(false);
    }
  };
  const viaWallet = () => viaPass(async () => {
    const w = await connectWallet();
    if (!w) throw new Error("Cancelled.");
    return passFromWallet(col, me!, { ...w, badge: wallet?.badge ?? (await hasBadge(w.address)) });
  });
  const upgraded = async () => {
    const r = await pay(`Mint ${col.name}`, {
      to: col.address, value: col.price * BigInt(n), data: encodeFunctionData({ abi: collectionAbi, functionName: "mint", args: [BigInt(n), NO_PASS] }),
    }, "It is in your upgraded wallet.");
    if (r) minted(r.logs);
  };

  const room = Math.min(col.perAccount - mine, left);
  const working = !!busy || checking;
  return (
    <div className={`panel ${className ?? ""}`}>
      <div className="hm-mint-stats">
        <Stat label="Price" value={col.price ? okbExact(col.price) : "Free"} unit={col.price ? "OKB" : undefined} />
        <Stat label="Minted" value={<Ticker value={col.totalMinted} />} unit={`/ ${int(col.maxSupply)}`} />
        <Stat label="Per Nest" value={int(col.perAccount)} />
      </div>
      <div className="hm-prog x-prog"><Progress value={col.totalMinted} max={col.maxSupply} label={`${col.name} minted`} /></div>
      {won ? (
        <div className="hm-party x-won">
          <Celebrate>{won.slice(0, 3).map((id) => <Drawn key={id} col={col} id={id} />)}</Celebrate>
          <div className="hm-party-txt">
            <b>{won.length > 1 ? `${won.length} are yours` : `#${won[0]} is yours`}</b>
            <span>X Layer checked your ML-DSA-65 signature to mint it.</span>
            <div className="row"><Button size="sm" variant="primary" onClick={() => go(itemLink(col.address, won[0]!))}>View it</Button><Button size="sm" onClick={() => go("/nest")}>My Nest</Button></div>
          </div>
        </div>
      ) : left <= 0 ? (
        <p className="hm-mint-closed"><b>Sold out.</b> Find one below, sold by its owner.</p>
      ) : state === "closed" || state === "soon" ? (
        <p className="hm-mint-closed"><b>Not open yet.</b> {state === "soon" && `Doors open ${when(col)}.`}</p>
      ) : wallet?.upgraded ? (
        <Button variant="primary" block size="lg" loading={working} onClick={() => void upgraded()}>Mint with your upgraded wallet</Button>
      ) : !saved ? (
        <Button variant="primary" block size="lg" icon="shield" onClick={() => setDialog("open-nest")}>Open a Nest and mint</Button>
      ) : room <= 0 ? (
        <p className="hm-mint-closed"><b>You have your share.</b> This Nest already minted {int(mine)}.</p>
      ) : state === "public" ? (
        <div className="hm-mint-btns">
          {room > 1 && <Stepper value={n} onChange={setN} max={room} />}
          <Button className="grow" variant="primary" size="lg" loading={working} onClick={() => void mint(NO_PASS)}>
            {col.price ? `Mint for ${okbExact(col.price * BigInt(n))} OKB` : "Mint for free"}
          </Button>
        </div>
      ) : (
        <div className="stack">
          <form className="x-invite" onSubmit={(e) => { e.preventDefault(); void viaPass(() => passFromInvite(col, me!, invite)); }}>
            <Input aria-label="Invite code" placeholder="Invite code" value={invite} onChange={(e) => setInvite(e.target.value)} mono />
            <Button type="submit" variant="primary" loading={working} disabled={!invite.trim()}>Mint</Button>
          </form>
          <Button block loading={working} icon="wallet" onClick={() => void viaWallet()}>
            {open(col.schedule.badgeStart) ? "I hold a PQSBT or I am on the list" : "My wallet is on the list"}
          </Button>
          <p className="hint">Your wallet only signs a message that names your Nest. {col.schedule.publicStart ? `Everyone else: ${when(col, true)}.` : ""}</p>
        </div>
      )}
    </div>
  );
}

const open = (t: number) => t !== 0 && Date.now() / 1000 >= t;
const when = (col: Collection, pub = false) => {
  const s = col.schedule;
  const t = pub ? s.publicStart : Math.min(...[s.passStart, s.badgeStart, s.publicStart].filter(Boolean));
  return new Date(t * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};

/** A fresh mint: an egg until its block is in, then the art. */
function Drawn({ col, id }: { col: Collection; id: number }) {
  const [seed, setSeed] = useState<`0x${string}` | null>(null);
  const { refresh } = useApp();
  useEffect(() => {
    if (seed) return;
    const t = window.setInterval(async () => {
      const [tk] = await reader.readContract({ address: col.address, abi: collectionAbi, functionName: "tokens", args: [BigInt(id), BigInt(id)] }).catch(() => []);
      if (tk && !/^0x0+$/.test(tk.seed)) {
        setSeed(tk.seed);
        refresh();
      }
    }, 2500);
    return () => window.clearInterval(t);
  }, [seed, id, col.address, refresh]);
  return <a href={`#${itemLink(col.address, id)}`} className="x-drawn"><TokenImg col={col.address} token={{ id, seed }} /></a>;
}
