import { createPortal } from "react-dom";
import { explorerTx } from "../lib/config";
import { useApp, type Toast } from "../state";
import { IconButton } from "./Button";
import { Icon } from "./Icon";
import { Qelvin } from "./Qelvin";

const STEPS = ["Sign", "Send", "Confirm"];

function Item({ t, onDismiss }: { t: Toast; onDismiss: () => void }) {
  const link = t.hash && explorerTx(t.hash);
  return (
    <div className={`toast is-${t.kind}`} role={t.kind === "err" ? "alert" : "status"}>
      <div className="ic" aria-hidden>
        <Qelvin key={t.kind} pose={t.kind === "pending" ? "walk" : t.kind === "ok" ? "celebrate" : "sad"} size={40} once={t.kind === "ok"} />
      </div>
      <div className="body">
        <div className="t">{t.title}</div>
        {t.detail && <div className="d">{t.detail}</div>}
        {t.kind === "pending" && (
          <ol className="steps" aria-label="Progress">
            {STEPS.map((s, i) => (
              <li key={s} className={i < t.step ? "done" : i === t.step ? "now" : ""} aria-current={i === t.step ? "step" : undefined}>{s}</li>
            ))}
          </ol>
        )}
        {link && (
          <div className="acts">
            <a href={link} target="_blank" rel="noreferrer noopener">View transaction <Icon name="ext" size="sm" /></a>
          </div>
        )}
      </div>
      {t.kind !== "pending" && <IconButton className="close" icon="x" label="Dismiss" size="sm" plain onClick={onDismiss} />}
    </div>
  );
}

export function ToastRegion() {
  const { toasts, dismiss } = useApp();
  return createPortal(
    <div className="toasts" aria-live="polite" aria-label="Notifications">
      {toasts.map((t) => <Item key={t.id} t={t} onDismiss={() => dismiss(t.id)} />)}
    </div>,
    document.body,
  );
}
