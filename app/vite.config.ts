import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

/** The built page may only talk to the chain and to our own server. */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const connect = [env.VITE_RPC_URL || "https://rpc.xlayer.tech", "https://rpc.xlayer.tech", "https://testrpc.xlayer.tech", env.VITE_SERVER_URL]
    .filter(Boolean).map((u) => new URL(u!).origin);
  const policy = [
    "default-src 'self'", "script-src 'self' https://challenges.cloudflare.com", "frame-src https://challenges.cloudflare.com", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob: https://ipfs.io https://*.ipfs.dweb.link https://arweave.net https://*.arweave.net", "font-src 'self'",
    `connect-src 'self' https://ipfs.io https://*.ipfs.dweb.link https://arweave.net https://*.arweave.net ${[...new Set(connect)].join(" ")}`, "worker-src 'self' blob:", "object-src 'none'", "base-uri 'none'", "form-action 'none'",
  ].join("; ");
  // Link previews need full addresses. Render tells the build where it will live.
  const site = env.VITE_SITE || process.env.RENDER_EXTERNAL_URL || "";
  return {
    plugins: [
      react(),
      { name: "site", transformIndexHtml: (html: string) => html.replaceAll("{{site}}", site) },
      { name: "csp", apply: "build", transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: policy }, injectTo: "head-prepend" as const }] },
    ],
    worker: { format: "es" },
    build: { target: "es2022" },
  };
});
