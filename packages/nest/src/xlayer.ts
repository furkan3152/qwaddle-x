/** X Layer's own post-quantum contracts. All but EoaPolicy exist only on mainnet. */
import type { Address } from "viem";

/** Wallets that switched off their old (ECDSA) key. */
export const EOA_POLICY = "0x97cfa1f04861fec1d3093caae908261fbe4e61ae" as Address;
/** The register of official post-quantum accounts. */
export const ACCOUNT_REGISTRY = "0x21061783e45483fdbffe3a59793a19605a38897d" as Address;
/**
 * The two owner validators in use. Read from the chain, since their source is not published: each
 * asks the ML-DSA-65 precompile and accepts nothing else.
 */
export const ML_DSA_VALIDATORS = ["0xb3d185adc428f5d00a7f9dc093c57e824567d750", "0x8378318511eeefd44f5c63c99db7a970f94095a2"] as [Address, Address];
/** The soulbound post-quantum badge. */
export const PQSBT = "0xb6cfcef7bfa347e9976d2a22eec6b8e48002db04" as Address;
