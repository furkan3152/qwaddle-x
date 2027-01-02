import assert from "node:assert/strict";
import { test } from "node:test";
import { cardCode } from "@qwaddle/nest/card";
import { checkPost, makePass, parsePost, readPass } from "./quote.ts";

const says = (status: number, body: unknown = {}) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const url = "https://x.com/Some_One/status/2124792662943257080?s=20";

test("reads links to posts and nothing else", () => {
  assert.deepEqual(parsePost(url), { handle: "Some_One", id: "2124792662943257080" });
  for (const bad of ["https://x.com/Some_One", "http://x.com/a/status/12345", "https://x.com.evil.io/a/status/12345", "https://evil.io/x.com/a/status/12345", "x"]) assert.equal(parsePost(bad), null);
});
test("a post counts only with its own author's code", async () => {
  const post = (author: string, text: string) => says(200, { author_url: `https://twitter.com/${author}`, html: `<blockquote><p>${text}</p></blockquote>` });
  assert.deepEqual(await checkPost(url, post("Some_One", `My card ${cardCode("some_one")}`)), { handle: "some_one", id: "2124792662943257080" });
  await assert.rejects(checkPost(url, post("Some_One", "hello")), /does not carry the code/);
  await assert.rejects(checkPost(url, post("Other", `My card ${cardCode("some_one")}`)), /@Other/); // X names the real author whatever the link says
  await assert.rejects(checkPost(url, says(404)), /does not show/);
  await assert.rejects(checkPost(url, says(503)), /not answering/);
});
test("nobody else can write a pass", () => {
  const pass = makePass("secret", "some_one");
  assert.equal(readPass("secret", pass), "some_one");
  assert.equal(readPass("other", pass), null);
  for (const bad of [pass.replace("some_one", "other"), "some_one.", "some_one", undefined, 5]) assert.equal(readPass("secret", bad), null);
});
