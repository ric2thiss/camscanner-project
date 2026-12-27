import test from "node:test";
import assert from "node:assert/strict";
import { configuredUrl, withTestSite } from "./test-site.mjs";

test("blank targets select local startup and invalid targets fail early", () => {
  assert.equal(configuredUrl("  "), undefined);
  for (const value of [
    "relative/path",
    "file:///index.html",
    "https://user:password@example.invalid/",
  ]) {
    assert.throws(() => configuredUrl(value), /SCAN_URL/);
  }
});

test("local tests select a free port, respect overrides and close on failure", async () => {
  const original = process.env.SCAN_URL;
  try {
    delete process.env.SCAN_URL;
    await withTestSite(async (first) => {
      assert.ok((await fetch(first)).ok);
      let second;
      await assert.rejects(
        withTestSite(async (url) => {
          assert.notEqual(first, url);
          second = url;
          assert.ok((await fetch(url)).ok);
          throw Error("simulated failure");
        }),
        /simulated failure/,
      );
      await assert.rejects(fetch(second));
      process.env.SCAN_URL = first + "?test=override";
      await withTestSite(async (target) => {
        assert.equal(target, process.env.SCAN_URL);
        assert.ok((await fetch(target)).ok);
      });
    });
  } finally {
    if (original === undefined) delete process.env.SCAN_URL;
    else process.env.SCAN_URL = original;
  }
});
