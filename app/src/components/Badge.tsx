import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

export type BadgeTone = "neutral" | "live" | "soon" | "ice" | "gold" | "danger" | "pq";

/** 20px pixel-framed tag in Silkscreen. `live` has a blinking pixel; `pq` is the vault status badge. */
export function Badge({ tone = "neutral", icon, children, title }: { tone?: BadgeTone; icon?: IconName; children: ReactNode; title?: string }) {
  return (
    <span className={`badge ${tone === "neutral" ? "" : tone}`} title={title}>
      {icon ? <Icon name={icon} /> : tone === "pq" ? <Icon name="shield" /> : null}
      {children}
    </span>
  );
}

/**
 * Chip. With `onRemove` it is a removable filter chip ("Trait  Value  x");
 * with `onClick` it is a toggle chip (`active` sets aria-pressed).
 */
export function Chip({
  label,
  value,
  onRemove,
  onClick,
  active,
}: {
  label?: ReactNode;
  value: ReactNode;
  onRemove?: () => void;
  onClick?: () => void;
  active?: boolean;
}) {
  if (onClick) {
    return (
      <button type="button" className="chip" aria-pressed={!!active} onClick={onClick}>
        {label && <b>{label}</b>}
        {value}
      </button>
    );
  }
  return (
    <span className="chip">
      {label && <b>{label}</b>}
      {value}
      {onRemove && (
        <button type="button" className="x" onClick={onRemove} aria-label={`Remove ${typeof label === "string" ? label + " " : ""}${typeof value === "string" ? value : "filter"}`}>
          <Icon name="x" size="sm" />
        </button>
      )}
    </span>
  );
}

/** Pixel section kicker led by a pixel diamond. */
export function Kicker({ tone = "ice", children }: { tone?: "ice" | "gold" | "aurora" | "feet"; children: ReactNode }) {
  return <span className={`kicker ${tone === "ice" ? "" : tone}`}>{children}</span>;
}
