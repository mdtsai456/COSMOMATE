/** What a build makes of the sources. */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { brotliDecompressSync, gunzipSync } from "node:zlib";

const frontend = new URL("../frontend/", import.meta.url);
const read = (path) => readFileSync(new URL(path, frontend), "utf8");

test("the page is built into one file, whose first screen asks for nothing but pictures", () => {
  execFileSync(process.execPath, ["tools/build.mjs"], { cwd: new URL("../", import.meta.url) });
  const page = read("dist/index.html");

  assert.doesNotMatch(page, /<script[^>]+src=|rel="(stylesheet|modulepreload|preload)"/);
  assert.doesNotMatch(page, /\/\* (early|styles|script) \*\/|<!--/, "every slot is filled");
  assert.match(page, /id="intro-login"/, "the opening scene needs no script to show");
  assert.equal(page.match(/<script>/g).length, 2);
  assert.equal(page.match(/<\/script>/g).length, 2, "no script ends itself early");

  const [folder] = page.match(/img\/[0-9a-f]{8}\//);
  assert.doesNotMatch(page, /\/img\/(?![0-9a-f]{8}\/)/, "every picture is asked for by its lasting name");
  assert.deepEqual(readdirSync(new URL(`dist/${folder}`, frontend)), readdirSync(new URL("img/", frontend)));
  for (const [copy, unpack] of [["br", brotliDecompressSync], ["gz", gunzipSync]]) {
    assert.equal(unpack(readFileSync(new URL(`dist/index.html.${copy}`, frontend))).toString(), page);
  }
});
