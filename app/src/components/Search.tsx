/** The search box: collections by name or address, one NFT by "name #12", and anyone's profile by address. */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { isAddress, type Address } from "viem";
import { collections, type Collection } from "../lib/data";
import { go } from "../router";
import { Icon } from "./Icon";
import { CollectionAvatar, colLink, itemLink, profileLink, short } from "./kit";

interface Hit { key: string; group: string; href: string; label: string; col?: Address }

function find(cols: Collection[], text: string): Hit[] {
  const q = text.trim().toLowerCase();
  if (!q) return [];
  if (isAddress(q, { strict: false })) {
    const col = cols.find((c) => c.address.toLowerCase() === q);
    const a = q as Address;
    return [
      ...(col ? [{ key: a, group: "Collection", href: colLink(col.address), label: col.name, col: col.address }] : []),
      { key: `u${a}`, group: "Account", href: profileLink(a), label: `What ${short(a)} holds` },
    ];
  }
  const [, name = "", digits] = /^(.*?)\s*#?\s*(\d{1,5})?$/.exec(q) ?? [];
  const named = cols.filter((c) => c.name.toLowerCase().includes(q) || c.symbol.toLowerCase() === q);
  const id = Number(digits ?? 0);
  const items = id ? cols.filter((c) => id <= c.totalMinted && c.name.toLowerCase().includes(name.trim())) : [];
  return [
    ...named.slice(0, 6).map((c) => ({ key: c.address, group: "Collections", href: colLink(c.address), label: c.name, col: c.address })),
    ...items.slice(0, 5).map((c) => ({ key: `${c.address}/${id}`, group: "Items", href: itemLink(c.address, id), label: `${c.name} #${id}`, col: c.address })),
  ];
}

export function SearchBox({ className, shortcut }: { className: string; shortcut?: boolean }) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const [cols, setCols] = useState<Collection[]>();
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const hits = useMemo(() => (cols ? find(cols, text) : []), [cols, text]);

  // Read when somebody starts to search, not on every page.
  useEffect(() => { if (open) collections(200).then(setCols, () => setCols((c) => c ?? [])); }, [open]);
  useEffect(() => setAt(0), [text]);
  useEffect(() => {
    if (!shortcut) return;
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || (e.target as HTMLElement).closest("input, textarea, select")) return;
      e.preventDefault();
      input.current?.focus();
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [shortcut]);

  const pick = (h: Hit) => { go(h.href); setOpen(false); setText(""); input.current?.blur(); };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") return open && text ? setText("") : input.current?.blur();
    if (e.key === "Enter" && hits[at]) return pick(hits[at]);
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step || !hits.length) return;
    e.preventDefault();
    setAt((at + step + hits.length) % hits.length);
  };
  const shown = open && !!text.trim();
  return (
    <div className={className} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOpen(false)}>
      <label className="search">
        <Icon name="search" />
        <span className="sr-only">Search collections, items and accounts</span>
        <input ref={input} type="search" role="combobox" aria-expanded={shown} aria-controls={id} aria-autocomplete="list" aria-activedescendant={shown && hits[at] ? `${id}-${at}` : undefined}
          placeholder="Search collections, items, accounts" value={text} onFocus={() => setOpen(true)} onChange={(e) => { setText(e.target.value); setOpen(true); }} onKeyDown={onKey} />
        {shortcut && !text && <span className="kbd" aria-hidden>/</span>}
      </label>
      {shown && (
        <div className="menu search-results" id={id} role="listbox" aria-label="Search results">
          {!hits.length && <div className="search-empty">{cols ? `Nothing matches “${text.trim()}”.` : "Searching…"}</div>}
          {hits.map((h, i) => (
            <div key={h.key} role="presentation">
              {h.group !== hits[i - 1]?.group && <div className="search-group" role="presentation">{h.group}</div>}
              <a id={`${id}-${i}`} role="option" aria-selected={i === at} className="search-hit" href={`#${h.href}`} tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={(e) => { e.preventDefault(); pick(h); }}>
                {h.col ? <CollectionAvatar col={h.col} size={32} /> : <Icon name="user" />}<span className="truncate">{h.label}</span>
              </a>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
