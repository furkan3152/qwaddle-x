import { useEffect, useRef, useState } from "react";
import { cardCode, drawCard, type CardOptions } from "../lib/card";
import { explain } from "../lib/chain";
import drop from "../lib/drop.json";
import { earnPass } from "../lib/nest";
import { query } from "../router";
import { btnClass, Button } from "./Button";
import { Input } from "./Form";
import { Human, type HumanRef } from "./Human";
import { Icon } from "./Icon";

/** On while our post has an address. Then a Genesis mint asks for a post on X that quotes it. */
export const CARD_NEEDED = !!drop.quote;
const NAME = "qwaddle:x-name";
export const xName = () => localStorage.getItem(NAME) ?? "";

/** Opens X with the text ready. The visitor adds the picture and posts it; this site never posts. */
const compose = (text: string, url = "") => `https://x.com/intent/post?text=${encodeURIComponent(text)}${url ? `&url=${encodeURIComponent(url)}` : ""}`;

function Card({ handle, penguin, canvas }: CardOptions & { canvas: React.RefObject<HTMLCanvasElement | null> }) {
  useEffect(() => { if (canvas.current) void drawCard(canvas.current, { handle, penguin }).catch(() => {}); }, [handle, penguin?.url, penguin?.id, canvas]);
  return <canvas ref={canvas} className="x-card" role="img" aria-label={`Minter card of @${handle}`} />;
}

/** Puts the card where it can be pasted, and as a file where the browser cannot do that. */
async function take(canvas: HTMLCanvasElement | null, name: string, file = false): Promise<"copied" | "saved"> {
  const blob = new Promise<Blob>((ok, no) => (canvas ? canvas.toBlob((b) => (b ? ok(b) : no(new Error("The card could not be drawn"))), "image/png") : no(new Error("No card yet"))));
  if (!file && !matchMedia("(pointer: coarse)").matches) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      return "copied";
    } catch { /* not allowed here: save it instead */ }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(await blob);
  a.download = `qwaddle-${name}.png`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return "saved";
}

/** Three steps to a pass: follow, quote our post with your card, show us the post. */
export function MinterCard({ onPass }: { onPass: () => void }) {
  const [typed, setTyped] = useState(xName);
  const [handle, setHandle] = useState(xName);
  const [followed, setFollowed] = useState(false);
  const [took, setTook] = useState<"copied" | "saved" | null>(null);
  const [post, setPost] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const clean = typed.trim().replace(/^@|^https:\/\/(www\.)?(x|twitter)\.com\//, "").replace(/[/?].*$/, "");
  const valid = /^\w{1,15}$/.test(clean);

  const [human, setHuman] = useState("");
  const robot = useRef<HumanRef>(null);
  const judging = !!query("judge");
  // The hackathon's judges try the mint without an account on X.
  useEffect(() => { if (judging && human) void earnPass({ judge: true, human }).then(onPass, (e) => setError(explain(e))); }, [human]); // eslint-disable-line react-hooks/exhaustive-deps

  const check = async () => {
    setBusy(true);
    setError("");
    try {
      await earnPass({ post, human });
      onPass();
    } catch (e) {
      setError(explain(e));
      robot.current?.again(); // a check counts once
    } finally {
      setBusy(false);
    }
  };
  const text = `My Qwaddle minter card: ${cardCode(handle)} 🐧\n\n1,111 pixel penguins on X Layer. Free mint, free gas.`;
  if (judging) return (
    <div className="stack">
      <p className="hint">Judge link: no post on X needed. One quick check that you are not a robot.</p>
      <Human ref={robot} onToken={setHuman} />
      {error && <p className="hint x-step-err" role="alert">{error}</p>}
    </div>
  );
  return (
    <ol className="x-steps">
      <li className={followed ? "done" : ""}>
        <b>Follow @{drop.follow}</b>
        <a className={btnClass({ size: "sm" })} href={`https://x.com/intent/follow?screen_name=${drop.follow}`} target="_blank" rel="noreferrer noopener" onClick={() => setFollowed(true)}>{followed ? "Opened" : "Follow"}</a>
      </li>
      <li className={took ? "done" : ""}>
        <b>Make your minter card</b>
        <form onSubmit={(e) => { e.preventDefault(); if (valid) { localStorage.setItem(NAME, clean); setHandle(clean); setTook(null); } }}>
          <Input aria-label="Your name on X" placeholder="@yourname" value={typed} onChange={(e) => setTyped(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
          <Button type="submit" size="sm" variant={handle ? "secondary" : "primary"} disabled={!valid || clean === handle}>Make it</Button>
        </form>
        {handle && (
          <>
            <Card handle={handle} canvas={canvas} />
            <div className="row wrap-row">
              <Button size="sm" variant={took ? "secondary" : "primary"} icon={took ? "check" : "download"} onClick={() => void take(canvas.current, handle).then(setTook, (e) => setError(explain(e)))}>{took === "copied" ? "Copied" : took === "saved" ? "Saved" : "Get the card"}</Button>
              <a className={btnClass({ size: "sm", variant: took ? "primary" : "secondary" })} href={compose(text, drop.quote)} target="_blank" rel="noreferrer noopener">Quote our post <Icon name="ext" size="sm" /></a>
            </div>
            {took && <p className="hint">{took === "copied" ? "Your card is copied. Paste it into the post." : "Your card is saved. Add it to the post."} Keep the code {cardCode(handle)} in the text.</p>}
          </>
        )}
      </li>
      <li>
        <b>Paste the link of your post</b>
        <form onSubmit={(e) => { e.preventDefault(); void check(); }}>
          <Input aria-label="Link of your post" placeholder="https://x.com/…/status/…" value={post} onChange={(e) => setPost(e.target.value)} invalid={!!error} />
          <Button type="submit" size="sm" variant="primary" loading={busy} disabled={!post.trim() || !human}>Unlock</Button>
        </form>
        <Human ref={robot} onToken={setHuman} />
        {error && <p className="hint x-step-err" role="alert">{error}</p>}
      </li>
    </ol>
  );
}

/** After the mint: the same card with the penguin that came out of the egg. */
export function HatchedCard({ url, id }: { url: string; id: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [took, setTook] = useState<"copied" | "saved" | null>(null);
  const handle = xName();
  if (!handle) return null;
  return (
    <div className="x-hatchcard">
      <Card handle={handle} penguin={{ url, id }} canvas={canvas} />
      <div className="row wrap-row">
        <Button size="sm" icon={took ? "check" : "download"} onClick={() => void take(canvas.current, `${handle}-${id}`).then(setTook, () => {})}>{took === "copied" ? "Copied" : took === "saved" ? "Saved" : "Get the card"}</Button>
        <a className={btnClass({ size: "sm" })} href={compose(`#${id} hatched from my egg 🐧\n\nFree mint, free gas on X Layer: qwaddle.app`)} target="_blank" rel="noreferrer noopener">Post it <Icon name="ext" size="sm" /></a>
      </div>
    </div>
  );
}
