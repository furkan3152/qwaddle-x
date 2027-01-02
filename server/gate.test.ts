import assert from "node:assert/strict";
import { test } from "node:test";
import { isHuman, once } from "./gate.ts";

const says = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

test("only a token Cloudflare accepts counts as a person", async () => {
  assert.equal(await isHuman("s", "t", says(200, { success: true })), true);
  assert.equal(await isHuman("s", "t", says(200, { success: false })), false);
  for (const none of [undefined, "", 5, "x".repeat(3000)]) assert.equal(await isHuman("s", none, says(200, { success: true })), false);
  await assert.rejects(isHuman("s", "t", says(500, {})), /not answering/); // no answer is not a yes
});
test("a name has one place, and gets it back only when it is freed", async () => {
  const o = once(undefined, "s");
  assert.deepEqual(await Promise.all([o.take("a"), o.take("a"), o.take("b")]), [true, false, true]);
  assert.equal(await o.has("a"), true);
  await o.free("a");
  assert.equal(await o.take("a"), true);
});
test("the database sees a hash, never a name, and its silence lets nobody through", async () => {
  const sent: { url: string; body: string }[] = [];
  const db = (async (url: string, init: RequestInit) => { sent.push({ url, body: String(init.body) }); return new Response(JSON.stringify({ rows: [{}] })); }) as unknown as typeof fetch;
  assert.equal(await once("postgresql://u:p@ep-x.neon.tech/db", "s", db).take("some_one"), true);
  assert.ok(sent.every((s) => s.url === "https://ep-x.neon.tech/sql" && !s.body.includes("some_one")));
  await assert.rejects(once("postgresql://u:p@ep-x.neon.tech/db", "s", says(500, {})).take("a"), /not answering/);
});
