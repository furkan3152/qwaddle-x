import { btnClass } from "./Button";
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
