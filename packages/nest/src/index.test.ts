/**
 * Fixed answers. A Nest's address comes from these keys, so a change here, however small, in this
 * file or in a dependency, would lock every owner out. If one of these fails, do not update it.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { executeDigest, mainKeyFrom, messageDigest, passMessage, recoverDigest, recoveryKeyFrom, signMain, mainInput, verifyMainInput } from "./index.ts";

const secret = new Uint8Array(32).fill(1);
const nest = "0x00000000000000000000000000000000000000a1";
const one = `0x${"11".repeat(32)}` as const;

const VECTORS = {
  main: "0x1a2859097cf591761297d4f1c557b7eb6fefa881622dc77f4531b124efd2b901",
  recovery: "0x57a7b0e34079e281fdd586d02b7fefefdc826ff914c3a5ee54565112db996c22",
  execute: "0xd69ec0957e01532660579f439718ae8a1d0bc6ac6e68220166a87142cd9d7fc4",
  recover: "0xca10bb732cbe9f58b05d2bbb05b6d4e452bb241575f6ab95f02d1a9b18a7fabc",
  message: "0x523e29c77350c2f1e9f7665e363a452df456ac8abff986abac68485f8a5150c4",
  pass: "0x4497bef4760ad7f30c63fbd582076249f8faf68f3e7776d04b3a3ae905c4c11b",
};

test("keys and digests never change", () => {
  assert.deepEqual(
    {
      main: mainKeyFrom(secret).id,
      recovery: recoveryKeyFrom(secret).id,
      execute: executeDigest(196, nest, [{ to: nest, value: 7n, data: "0x1234" }], 3n, 1_800_000_000n),
      recover: recoverDigest(196, nest, one, 2n),
      message: messageDigest(196, nest, one),
      pass: passMessage(196, nest, nest),
    },
    VECTORS,
  );
});

test("a short secret is refused", () => {
  assert.throws(() => mainKeyFrom(new Uint8Array(19)));
  assert.throws(() => recoveryKeyFrom(new Uint8Array(19)));
});

test("a signature fits its key and its message only", () => {
  const [a, b] = [mainKeyFrom(secret), mainKeyFrom(new Uint8Array(32).fill(2))];
  const sig = signMain(a, one);
  assert.equal(verifyMainInput(mainInput(a.publicKey, sig, one)), true);
  assert.equal(verifyMainInput(mainInput(b.publicKey, sig, one)), false);
  assert.equal(verifyMainInput(mainInput(a.publicKey, sig, `0x${"12".repeat(32)}`)), false);
});
