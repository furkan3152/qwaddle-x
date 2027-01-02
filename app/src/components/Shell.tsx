import { useEffect, useState } from "react";
import { CHAIN_NAME, explorerAddress, IS_MAINNET } from "../lib/config";
import type { Route } from "../router";
import { useApp } from "../state";
import { Button, IconButton } from "./Button";
import { Icon, type IconName } from "./Icon";
import { okb } from "./kit";
import { Sheet } from "./Overlay";
import { Qelvin } from "./Qelvin";
import { SearchBox } from "./Search";

interface Place { page: Route["page"]; href: string; label: string; icon: IconName }
const PLACES: Place[][] = [
  [
    { page: "explore", href: "#/", label: "Discover", icon: "compass" },
    { page: "collections", href: "#/collections", label: "Collections", icon: "grid" },
    { page: "drops", href: "#/drops", label: "Drops", icon: "sparkle" },
    { page: "activity", href: "#/activity", label: "Activity", icon: "activity" },
  ],
  [
    { page: "nest", href: "#/nest", label: "My Nest", icon: "vault" },
    { page: "create", href: "#/create", label: "Launch", icon: "plus" },
  ],
  [
    { page: "check", href: "#/check", label: "Wallet check", icon: "shield" },
    { page: "stats", href: "#/stats", label: "Numbers", icon: "gauge" },
  ],
];
const at = (page: Route["page"]) => PLACES.flat().find((p) => p.page === page)!;
const TABS = [at("explore"), at("drops"), at("create"), at("activity"), at("nest")];
const current = (r: Route): Route["page"] => (r.page === "collection" || r.page === "item" || r.page === "profile" ? "collections" : r.page);

const Places = ({ route, onPick }: { route: Route; onPick?: () => void }) => PLACES.map((group) => (
  <ul key={group[0]!.page}>
    {group.map((p) => (
      <li key={p.page}><a href={p.href} onClick={onPick} aria-current={current(route) === p.page ? "page" : undefined}><Icon name={p.icon} size="lg" /><span>{p.label}</span></a></li>
    ))}
  </ul>
));

/** The marketplace's menu down the left edge. It shows icons, and their names while pointed at or focused. */
export const Rail = ({ route }: { route: Route }) => <nav className="rail" aria-label="Main"><Places route={route} /></nav>;

export function Header({ route }: { route: Route }) {
  const { saved, nest, unlocked, setDialog } = useApp();
  const [menu, setMenu] = useState(false);
  return (
    <header className="hdr">
      <div className="hdr-in">
        <IconButton className="hdr-menu" icon="menu" label="Menu" plain aria-expanded={menu} onClick={() => setMenu(true)} />
        <a className="logo" href="#/" aria-label="Qwaddle home">
          <img src="/qwaddle-mark.png" alt="" width={32} height={32} />
          <span className="wordmark">Qwaddle</span>
        </a>
        <SearchBox className="hdr-search hdr-search-in" shortcut />
        <div className="hdr-right">
          <span className="x-net badge"><i aria-hidden /> {CHAIN_NAME}</span>
          {saved ? (
            <a className="acct" href="#/nest" aria-label="My Nest" aria-current={route.page === "nest" ? "page" : undefined}>
              <span className={`pq-dot ${unlocked ? "" : "setup"}`} title={unlocked ? "Unlocked" : "Locked"} aria-hidden />
              <span className="bal">{nest ? `${okb(nest.balance, 3)} OKB` : "My Nest"}</span>
              <span className="av"><img src="/qelvin-32.png" alt="" width={28} height={28} /></span>
            </a>
          ) : (
            <Button variant="primary" size="sm" onClick={() => setDialog("open-nest")}>Open a Nest</Button>
          )}
        </div>
      </div>
      <Sheet open={menu} onClose={() => setMenu(false)} title="Menu"><nav className="rail-sheet" aria-label="All pages"><Places route={route} onPick={() => setMenu(false)} /></nav></Sheet>
    </header>
  );
}

export function TabBar({ route }: { route: Route }) {
  const now = current(route);
  return (
    <nav className="tabbar" aria-label="Main">
      {TABS.map((n) => (
        <a key={n.page} href={n.href} aria-current={now === n.page ? "page" : undefined}><Icon name={n.icon} />{n.label}</a>
      ))}
    </nav>
  );
}

/** Qelvin walks along the footer once it is on screen. */
export function Footer() {
  const { deployment } = useApp();
  const [on, setOn] = useState(false);
  const [el, ref] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setOn(!!e?.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, [el]);
  const link = deployment && explorerAddress(deployment.qwaddle);
  return (
    <footer className="ftr" ref={ref}>
      <div className={`ftr-walk ${on ? "on" : ""}`} aria-hidden><div className="ftr-step"><Qelvin pose="walk" size={80} /></div></div>
      <div className="wrap ftr-in">
        <span className="ftr-brand"><img src="/qwaddle-mark.png" alt="" width={24} height={24} /><b>Qwaddle</b></span>
        <span>Quantum-protected NFTs on {CHAIN_NAME}.</span>
        <span className="beta">{IS_MAINNET ? "Unaudited beta: only use amounts you can afford to lose." : "Test network: nothing here has real value."}</span>
        <span className="ftr-links">
          <a href="#/check">How it is protected</a>
          <a href="#/heist">The heist</a>
          <a href="#/stats">Numbers</a>
          <a href="https://x.com/QwaddlePad" target="_blank" rel="noreferrer noopener">X</a>
          {link && <a href={link} target="_blank" rel="noreferrer noopener">Contracts</a>}
        </span>
      </div>
    </footer>
  );
}
