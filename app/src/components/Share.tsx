import { useState } from "react";
import { btnClass, Button } from "./Button";
import { Icon } from "./Icon";

/** Opens X with a post ready to edit. Nothing is posted by this site. */
export function ShareOnX({ text, path }: { text: string; path: string }) {
  const url = `${location.origin}/#${path}`;
  return (
    <a className={btnClass({ size: "sm" })} href={`https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`} target="_blank" rel="noreferrer noopener">
      <Icon name="ext" size="sm" /> Share
    </a>
  );
}

export function CopyLink({ path }: { path: string }) {
  const [done, setDone] = useState(false);
  return <Button size="sm" icon={done ? "check" : "copy"} onClick={() => void navigator.clipboard.writeText(`${location.origin}/#${path}`).then(() => setDone(true))}>{done ? "Copied" : "Copy link"}</Button>;
}
