/** Keys live here, away from the page. The page can ask for a signature, never for a key. */
import { mainKeyFrom, recoveryKeyFrom, signMain, signRecovery, type MainKey } from "@qwaddle/nest";
import type { Hex } from "viem";

let main: MainKey | null = null;

type Ask =
  | { id: number; do: "unlock"; secret: Uint8Array }
  | { id: number; do: "lock" }
  | { id: number; do: "sign"; digest: Hex }
  | { id: number; do: "mainId"; secret: Uint8Array }
  | { id: number; do: "recoveryId"; secret: Uint8Array }
  | { id: number; do: "signRecovery"; secret: Uint8Array; digest: Hex };

const run = (m: Ask): unknown => {
  switch (m.do) {
    case "unlock":
      main = mainKeyFrom(m.secret);
      m.secret.fill(0);
      return { id: main.id, publicKey: main.publicKey };
    case "lock":
      main?.secretKey.fill(0);
      main = null;
      return null;
    case "sign": {
      if (!main) throw new Error("The Nest is locked");
      const start = performance.now();
      return { sig: signMain(main, m.digest), ms: performance.now() - start };
    }
    case "mainId": {
      const k = mainKeyFrom(m.secret);
      k.secretKey.fill(0);
      return k.id;
    }
    case "recoveryId": {
      const k = recoveryKeyFrom(m.secret);
      k.secretKey.fill(0);
      return k.id;
    }
    case "signRecovery": {
      const k = recoveryKeyFrom(m.secret);
      const sig = signRecovery(k, m.digest);
      k.secretKey.fill(0);
      return { id: k.id, sig };
    }
  }
};

self.onmessage = (e: MessageEvent<Ask>) => {
  try {
    self.postMessage({ id: e.data.id, ok: run(e.data) });
  } catch (err) {
    self.postMessage({ id: e.data.id, error: err instanceof Error ? err.message : String(err) });
  }
};
