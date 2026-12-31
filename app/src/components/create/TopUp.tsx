import type { Address } from "viem";
import { useApp } from "../../state";
import { Button } from "../Button";
import { okb } from "../kit";
import { CopyAddress } from "../parts";

/** The Nest needs OKB. It can come from any exchange or wallet; one click if a wallet is here. */
export function TopUp({ nest, missing }: { nest: Address; missing: bigint }) {
  const { pay, busy } = useApp();
  // Rounded up to a figure a person would type, with a little to spare.
  const unit = 10n ** 15n;
  const amount = ((missing * 11n) / 10n / unit + 1n) * unit;
  return (
    <div className="x-topup">
      <p className="small"><b>Your Nest needs about {okb(amount, 4)} OKB more.</b> Send it on X Layer from an exchange or a wallet to:</p>
      <CopyAddress address={nest} chars={8} label="Copy my Nest's address" />
      <Button size="sm" icon="wallet" loading={!!busy} onClick={() => void pay("Top up my Nest", { to: nest, value: amount, data: "0x" }, "Your Nest has it.")}>Send it from my wallet</Button>
    </div>
  );
}
