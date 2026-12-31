/**
 * Keys and signatures for a Qwaddle Nest.
 *
 * All post-quantum work is done by OKX's xlayer-pqc SDK. This file only decides what is
 * signed and how one 32-byte secret becomes the two keys of a Nest.
 */
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { concat, encodeAbiParameters, hashTypedData, keccak256, toBytes, toHex, type Address, type Hex } from "viem";
import * as mldsa from "xlayer-pqc/ml-dsa";
import * as slhdsa from "xlayer-pqc/slh-dsa";

export interface Call {
  to: Address;
  value: bigint;
  data: Hex;
}

/** ML-DSA-65: signs everything a Nest does. */
export interface MainKey {
  secretKey: Uint8Array;
  publicKey: Hex;
  /** keccak256 of the public key: what the Nest stores. */
  id: Hex;
}

/** SLH-DSA-SHA2-128s: can only replace a lost main key, after a delay. */
export interface RecoveryKey {
  secretKey: Uint8Array;
  /** The 32-byte public key itself: what the Nest stores. */
  id: Hex;
}

const derive = (secret: Uint8Array, info: string, length: number) => {
  if (secret.length < 32) throw new Error("A key secret needs at least 32 bytes");
  return hkdf(sha256, secret, toBytes("qwaddle-nest-v1"), toBytes(info), length);
};

export function mainKeyFrom(secret: Uint8Array): MainKey {
  const { secretKey, publicKey } = mldsa.keygenFromSeed(derive(secret, "main/ml-dsa-65", mldsa.SEED_LEN));
  return { secretKey, publicKey: toHex(publicKey), id: keccak256(publicKey) };
}

/** Slow by design of the scheme: about a second in a browser. */
export function recoveryKeyFrom(secret: Uint8Array): RecoveryKey {
  const { secretKey, publicKey } = slhdsa.keygenFromSeed(derive(secret, "recovery/slh-dsa-sha2-128s", slhdsa.SEED_LEN));
  return { secretKey, id: toHex(publicKey) };
}

const domain = (chainId: number, nest: Address) =>
  ({ name: "Qwaddle Nest", version: "1", chainId, verifyingContract: nest }) as const;

export const executeDigest = (chainId: number, nest: Address, calls: Call[], nonce: bigint, deadline: bigint): Hex =>
  hashTypedData({
    domain: domain(chainId, nest),
    types: {
      Execute: [
        { name: "calls", type: "Call[]" },
        { name: "nonce", type: "uint256" },
        { name: "deadline", type: "uint256" },
      ],
      Call: [
        { name: "to", type: "address" },
        { name: "value", type: "uint256" },
        { name: "data", type: "bytes" },
      ],
    },
    primaryType: "Execute",
    message: { calls, nonce, deadline },
  });

export const recoverDigest = (chainId: number, nest: Address, newMainKey: Hex, recoveryNonce: bigint): Hex =>
  hashTypedData({
    domain: domain(chainId, nest),
    types: {
      Recover: [
        { name: "newMainKey", type: "bytes32" },
        { name: "recoveryNonce", type: "uint256" },
      ],
    },
    primaryType: "Recover",
    message: { newMainKey, recoveryNonce },
  });

export const messageDigest = (chainId: number, nest: Address, hash: Hex): Hex =>
  hashTypedData({
    domain: domain(chainId, nest),
    types: { Message: [{ name: "hash", type: "bytes32" }] },
    primaryType: "Message",
    message: { hash },
  });

export const signMain = (key: MainKey, digest: Hex): Hex => toHex(mldsa.sign(key.secretKey, toBytes(digest)));
export const signRecovery = (key: RecoveryKey, digest: Hex): Hex => toHex(slhdsa.sign(key.secretKey, toBytes(digest)));

/** What a mint pass holder signs, as a personal message, to let `account` use the pass. */
export const passMessage = (chainId: number, collection: Address, account: Address): Hex =>
  keccak256(
    encodeAbiParameters(
      [{ type: "string" }, { type: "uint256" }, { type: "address" }, { type: "address" }],
      ["Qwaddle pass", BigInt(chainId), collection, account],
    ),
  );

export const ML_DSA_PRECOMPILE = mldsa.ML_DSA_PRECOMPILE_ADDRESS_HEX as Address;
export const SLH_DSA_PRECOMPILE = slhdsa.SLH_DSA_PRECOMPILE_ADDRESS_HEX as Address;

/** The exact bytes the ML-DSA precompile receives from a Nest. */
export const mainInput = (publicKey: Hex, sig: Hex, digest: Hex): Hex => concat([publicKey, sig, digest]);
export const recoveryInput = (publicKey: Hex, digest: Hex, sig: Hex): Hex => concat([publicKey, digest, sig]);
export const verifyMainInput = (input: Hex): boolean => mldsa.verifyInput(toBytes(input));
export const verifyRecoveryInput = (input: Hex): boolean => slhdsa.verifyInput(toBytes(input));
