import { chromium, webkit } from "playwright";
import { PDFDocument } from "pdf-lib";
import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";
import assert from "node:assert/strict";
import { withTestSite } from "./test-site.mjs";

await withTestSite(async (siteUrl) => {
  const safari = process.argv.includes("--webkit");
  const browser = safari
    ? await webkit.launch()
    : await chromium.launch({
        args: [
          "--use-fake-device-for-media-stream",
          "--use-fake-ui-for-media-stream",
        ],
      });
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    p.on("pageerror", console.error);
    p.setDefaultTimeout(7000);
    await p.goto(siteUrl);
    await p.waitForTimeout(1800);
    const sample = await p.screenshot({ path: "desktop.png" });
    await p.setViewportSize({ width: 375, height: 740 });
    await p.screenshot({ path: "mobile.png" });
    const click = (s) => p.locator(s).first().click();
    await p.setInputFiles("#images", {
      name: "second.png",
      mimeType: "image/png",
      buffer: sample,
    });
    await p.setInputFiles("#images", {
      name: "sample.png",
      mimeType: "image/png",
      buffer: sample,
    });
    await click("text=Enhance");
    await click("[title=Rotate]");
    await p.waitForSelector("canvas");
    await click("[title=Crop]");
    const r = await p.locator("#preview canvas").boundingBox();
    await p.mouse.move(r.x + 5, r.y + 5);
    await p.mouse.down();
    await p.mouse.move(r.x + r.width - 5, r.y + r.height - 5);
    await p.mouse.up();
    await click("text=Apply crop");
    await click("#save");
    await p.getByRole("button", { name: "Save in this browser" }).click();
    await p.waitForSelector("#toast");
    await p.reload();
    await click("#library");
    await click(".saved-open");
    async function file(selector) {
      if (selector) await click(selector);
      const d = p.waitForEvent("download");
      await click('dialog button:has-text("Download")');
      return readFile(await (await d).path());
    }
    await click("#exportBtn");
    assert.equal(
      (await PDFDocument.load(await file("text=All pages"))).getPageCount(),
      2,
    );
    await click("#exportBtn");
    assert.equal(
      Object.keys(unzipSync(await file("text=Separate PDFs"))).length,
      2,
    );
    await click("#save");
    const buffer = await file(null);
    await p.reload();
    await p.setInputFiles("#file", {
      name: "test.wavescan",
      mimeType: "application/octet-stream",
      buffer,
    });
    await p.waitForSelector("canvas");
    assert.equal(await p.locator("#count").innerText(), "2");
    console.log("Passed");
  } finally {
    await browser.close();
  }
});
