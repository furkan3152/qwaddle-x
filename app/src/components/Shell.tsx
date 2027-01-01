import { useEffect, useState } from "react";
import { CHAIN_NAME, explorerAddress, IS_MAINNET } from "../lib/config";
import type { Route } from "../router";
import { useApp } from "../state";
import { Button } from "./Button";
import { Icon, type IconName } from "./Icon";
import { okb } from "./kit";
import { Qelvin } from "./Qelvin";
import { SearchBox } from "./Search";

const NAV: { page: Route["page"]; href: string; label: string; icon: IconName }[] = [
  { page: "explore", href: "#/", label: "Explore", icon: "compass" },
  { page: "heist", href: "#/heist", label: "Heist", icon: "key" },
  { page: "create", href: "#/create", label: "Create", icon: "sparkle" },
  { page: "check", href: "#/check", label: "Check", icon: "shield" },
  { page: "nest", href: "#/nest", label: "My Nest", icon: "vault" },
];
const current = (r: Route): Route["page"] => (r.page === "collection" || r.page === "item" || r.page === "profile" ? "explore" : r.page);

export function Header({ route }: { route: Route }) {
  const { saved, nest, unlocked, setDialog } = useApp();
  const at = current(route);
  return (
    <header className="hdr">
      <div className="wrap hdr-in">
        <a className="logo" href="#/" aria-label="Qwaddle home">
          <img src="/qwaddle-mark.png" alt="" width={32} height={32} />
          <span className="wordmark">Qwaddle</span>
        </a>
        <SearchBox className="hdr-search hdr-search-in" shortcut />
        <nav className="nav x-nav" aria-label="Main">
          {NAV.slice(0, 4).map((n) => (
            <a key={n.page} href={n.href} aria-current={at === n.page ? "page" : undefined}>{n.label}</a>
          ))}
        </nav>
        <div className="hdr-right">
          <span className="x-net badge"><i aria-hidden /> {CHAIN_NAME}</span>
          {saved ? (
            <a className="acct" href="#/nest" aria-label="My Nest" aria-current={at === "nest" ? "page" : undefined}>
              <span className={`pq-dot ${unlocked ? "" : "setup"}`} title={unlocked ? "Unlocked" : "Locked"} aria-hidden />
              <span className="bal">{nest ? `${okb(nest.balance, 3)} OKB` : "My Nest"}</span>
              <span className="av"><img src="/qelvin-32.png" alt="" width={28} height={28} /></span>
            </a>
          ) : (
            <Button variant="primary" size="sm" onClick={() => setDialog("open-nest")}>Open a Nest</Button>
          )}
        </div>
      </div>
    </header>
  );
}

export function TabBar({ route }: { route: Route }) {
  const at = current(route);
  return (
    <nav className="tabbar" aria-label="Main">
      {NAV.map((n) => (
        <a key={n.page} href={n.href} aria-current={at === n.page ? "page" : undefined}><Icon name={n.icon} />{n.label}</a>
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
          <a href="#/stats">Numbers</a>
          {link && <a href={link} target="_blank" rel="noreferrer noopener">Contracts</a>}
        </span>
      </div>
    </footer>
  );
}
