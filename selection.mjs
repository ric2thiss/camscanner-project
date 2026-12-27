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
        [1, 2, 3].map((n) => ({
          name: n + ".png",
          mimeType: "image/png",
          buffer: sample,
        })),
      );
      const click = (name) =>
        p.getByRole("button", { name, exact: true }).click();
      await click("Page 2");
      for (const n of [1, 3]) await p.getByLabel("Select page " + n).check();
      await click("Grayscale");
      await click("Adjust");
      await p.getByRole("slider", { name: "Brightness" }).press("ArrowRight");
      await click("Apply to selected (2)");
      await click("Compare");
      const slider = p.getByRole("slider", { name: "Before and after" });
      await slider.press("End");
      assert.equal(await slider.inputValue(), "100");
      assert(
        await p.locator(".comparison").evaluate((el) => {
          const [a, b] = el.querySelectorAll("canvas");
          return (
            a.toDataURL() !== b.toDataURL() &&
            a.clientWidth === b.clientWidth &&
            a.clientWidth > 0 &&
            getComputedStyle(b).clipPath !== "none"
          );
        }),
      );
      await click("Close");
      await click("Clear selection");
      await click("Select all");
      assert.equal(await p.locator("#pages :checked").count(), 3);
      await click("Clear selection");
      await click("Save");
      const event = p.waitForEvent("download");
      await click("Download editable project");
      const buffer = await readFile(await (await event).path());
      const project = JSON.parse(buffer);
      assert.deepEqual(
        project.pages.map((x) => x.filter),
        [2, 0, 2],
      );
      assert.deepEqual(
        project.pages.map((x) => x.adjustments?.Brightness),
        [1, undefined, 1],
      );
      console.log(engine.name(), "passed");
    } finally {
      await browser.close();
    }
  }
});
