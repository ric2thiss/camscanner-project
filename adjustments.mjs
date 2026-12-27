import { chromium, webkit } from "playwright";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { withTestSite } from "./test-site.mjs";

await withTestSite(async (siteUrl) => {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const p = await browser.newPage({
        viewport: { width: 375, height: 760 },
        reducedMotion: "reduce",
      });
      p.setDefaultTimeout(7000);
      await p.goto(siteUrl);
      const sample = await p.screenshot();
      await p.setInputFiles(
        "#images",
        [1, 2].map((n) => ({
          name: n + ".png",
          mimeType: "image/png",
          buffer: sample,
        })),
      );
      const click = (name) =>
        p.getByRole("button", { name, exact: true }).click();
      await click("Apply filter to all");
      await click("Cancel");
      await click("Enhance");
      await click("Adjust");
      for (const label of [
        "Brightness",
        "Contrast",
        "Sharpness",
        "Whiteness",
      ]) {
        await p.getByRole("slider", { name: label }).press("ArrowRight");
      }
      assert(await p.locator(".tones canvas").isVisible());
      assert(
        await p
          .locator("#modal")
          .evaluate((d) => d.scrollWidth <= d.clientWidth),
      );
      await click("Apply to this page");
      await click("Page 1");
      await click("Adjust");
      assert.equal(
        await p.getByRole("slider", { name: "Brightness" }).inputValue(),
        "0",
      );
      await click("Cancel");
      await click("Page 2");
      await click("Apply filter to all");
      await click("Apply to all pages");
      await p.waitForSelector("dialog", { state: "hidden" });
      await click("Page 1");
      await click("Adjust");
      assert.equal(
        await p.getByRole("slider", { name: "Contrast" }).inputValue(),
        "0",
      );
      await click("Cancel");
      assert.equal(await p.locator("#filters .active").innerText(), "Enhance");
      await click("Grayscale");
      await click("Page 2");
      await click("Adjust");
      assert.equal(
        await p.getByRole("slider", { name: "Sharpness" }).inputValue(),
        "1",
      );
      await click("Apply to all pages");
      await p.waitForSelector("dialog", { state: "hidden" });
      await click("Save");
      const event = p.waitForEvent("download");
      await click("Download editable project");
      const buffer = await readFile(await (await event).path());
      const project = JSON.parse(buffer);
      assert.deepEqual(
        project.pages.map((x) => x.filter),
        [2, 1],
      );
      for (const page of project.pages)
        assert.deepEqual(Object.values(page.adjustments), [1, 1, 1, 1]);
      await p.reload();
      await p.setInputFiles("#file", {
        name: "saved.wavescan",
        mimeType: "application/octet-stream",
        buffer,
      });
      await click("Adjust");
      assert.equal(
        await p.getByRole("slider", { name: "Whiteness" }).inputValue(),
        "1",
      );
      console.log(engine.name(), "passed");
    } finally {
      await browser.close();
    }
  }
});
