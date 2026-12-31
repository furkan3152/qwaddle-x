/** OKB amounts as people read them. */
import { ethFull, ethShort } from "./ethText";

export const okb = (wei: bigint | null | undefined, digits = 4) => (wei === null || wei === undefined ? "—" : ethShort(wei, digits));
export const okbExact = (wei: bigint) => ethFull(wei);
