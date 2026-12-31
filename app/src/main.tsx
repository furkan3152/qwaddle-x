import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter/opsz.css";
import "@fontsource/pixelify-sans/latin-600.css";
import "@fontsource/pixelify-sans/latin-700.css";
import "@fontsource/silkscreen/latin-400.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "@fontsource/jetbrains-mono/latin-500.css";
import "./styles/index.css";
import { App } from "./App";
import { AppProvider } from "./state";

const root = createRoot(document.getElementById("root")!);
// Inside someone else's frame a click could be stolen, so nothing but a link loads there.
if (window.self !== window.top) {
  root.render(<div className="empty"><h3>Open Qwaddle in its own tab</h3><div className="actions"><a className="btn primary" href={location.href} target="_blank" rel="noopener noreferrer">Open</a></div></div>);
} else {
  root.render(<StrictMode><AppProvider><App /></AppProvider></StrictMode>);
}
