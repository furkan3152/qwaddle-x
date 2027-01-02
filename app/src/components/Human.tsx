import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import drop from "../lib/drop.json";

interface Turnstile {
  render: (el: HTMLElement, o: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
}
const SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let loading: Promise<Turnstile> | null = null;
/** Loaded only where a mint asks for it. */
const load = () => (loading ??= new Promise<Turnstile>((ok, no) => {
  const s = document.createElement("script");
  s.src = SRC;
  s.onload = () => ok((window as unknown as { turnstile: Turnstile }).turnstile);
  s.onerror = () => { loading = null; s.remove(); no(new Error("blocked")); };
  document.head.append(s);
}));

export interface HumanRef { again: () => void }

/** Cloudflare's robot check. Most visitors only see it tick itself. Gives "" while there is no valid answer. */
export const Human = forwardRef<HumanRef, { onToken: (token: string) => void }>(function Human({ onToken }, ref) {
  const el = useRef<HTMLDivElement>(null);
  const id = useRef<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  useImperativeHandle(ref, () => ({ again: () => { onToken(""); if (id.current) void load().then((t) => t.reset(id.current!)); } }));
  useEffect(() => {
    let gone = false;
    load().then((t) => {
      if (gone || !el.current) return;
      id.current = t.render(el.current, { sitekey: drop.human, theme: "dark", size: "flexible", callback: onToken, "expired-callback": () => onToken(""), "error-callback": () => onToken("") });
    }, () => setBlocked(true));
    return () => { gone = true; if (id.current) void load().then((t) => t.remove(id.current!)); id.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return blocked ? <p className="hint x-step-err" role="alert">The robot check could not load. An ad blocker may be in the way.</p> : <div ref={el} className="x-human" />;
});
