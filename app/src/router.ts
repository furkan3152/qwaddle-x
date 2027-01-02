import { useEffect, useState } from "react";
import type { Address } from "viem";
import { leaveOverlaysTo } from "./lib/overlayHistory";

/** #/, #/c/<address>, #/c/<address>/<id>, #/u/<address>, #/collections, #/drops, #/activity, #/create, #/nest, #/heist, #/stats, #/check, #/check/<address>. */
export type Route =
  | { page: "explore" }
  | { page: "collection"; address: Address }
  | { page: "item"; address: Address; id: number }
  | { page: "collections" }
  | { page: "drops" }
  | { page: "activity" }
  | { page: "create" }
  | { page: "nest" }
  | { page: "profile"; address: Address }
  | { page: "heist" }
  | { page: "stats" }
  | { page: "check"; address?: Address }
  | { page: "notfound" };

export function parse(hash: string): Route {
  const [a, b, c, ...rest] = hash.replace(/^#\/?/, "").replace(/\?.*$/, "").split("/").filter(Boolean);
  if (!a) return { page: "explore" };
  const addr = b && /^0x[0-9a-fA-F]{40}$/.test(b) ? (b as Address) : null;
  if (a === "c" && addr && !rest.length) {
    if (!c) return { page: "collection", address: addr };
    if (/^\d{1,5}$/.test(c)) return { page: "item", address: addr, id: Number(c) };
  }
  if (a === "u" && addr && !c) return { page: "profile", address: addr };
  if (a === "check" && !c) return b && !addr ? { page: "notfound" } : { page: "check", address: addr ?? undefined };
  if ((a === "collections" || a === "drops" || a === "activity" || a === "create" || a === "nest" || a === "heist" || a === "stats") && !b) return { page: a };
  return { page: "notfound" };
}

export const query = (key: string) => new URLSearchParams(location.hash.split("?")[1] ?? "").get(key);

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parse(location.hash));
  useEffect(() => {
    const on = () => {
      setRoute(parse(location.hash));
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}

export const go = (path: string) => {
  if (!leaveOverlaysTo(`#${path}`)) location.hash = path;
};
