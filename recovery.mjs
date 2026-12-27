import { chromium, webkit } from "playwright";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { withTestSite } from "./test-site.mjs";

await withTestSite(async (siteUrl) => {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const ctx = await browser.newContext({
        viewport: { width: 375, height: 780 },
        reducedMotion: "reduce",
      });
      ctx.setDefaultTimeout(20000);
      let p = await ctx.newPage();
      const click = (name) =>
        p.getByRole("button", { name, exact: true }).click();
      const saved = () =>
        p
          .locator("#saveStatus")
          .getByText("Saved locally", { exact: true })
          .waitFor();
      await p.goto(siteUrl);
      await p.waitForSelector("#splash", { state: "hidden" });
      const buffer = await p.screenshot();
      await p.setInputFiles(
        "#images",
        [1, 2].map((i) => ({
          name: i + ".png",
          mimeType: "image/png",
          buffer,
        })),
      );
      await p.waitForSelector(".page-item:nth-child(2)");
      await click("Page 1");
      await click("Grayscale");
      await click("Rotate");
      p.once("dialog", (d) => d.accept());
      await click("Delete page");
      await click("Undo");
      await saved();
      await p.reload();
      await p.waitForSelector("#preview canvas");
      assert.equal(
        await p.locator("#filters .active").innerText(),
        "Grayscale",
      );
      assert.equal(await p.locator("#pages img").count(), 2);
      assert(await p.locator("#redo").isEnabled());
      await click("Redo");
      await saved();
      await p.close();
      p = await ctx.newPage();
      await p.goto(siteUrl);
      await p.click(".saved-open");
      await p.waitForSelector("#preview canvas");
      assert.equal(await p.locator("#pages img").count(), 1);
      await click("Undo");
      await saved();
      await click("Save");
      await p.getByRole("checkbox", { name: /Include edit history/ }).check();
      const download = p.waitForEvent("download");
      await click("Download editable project");
      const backup = await readFile(await (await download).path());
      await click("My scans");
      await p.waitForSelector(".saved-open");
      await p.setInputFiles("#file", {
        name: "backup.wavescan",
        mimeType: "application/octet-stream",
        buffer: backup,
      });
      await p.waitForSelector("#studio #redo:not(:disabled)");
      await saved();
      await click("Redo");
      assert.equal(await p.locator("#pages img").count(), 1);
      await click("Undo");
      await click("Undo");
      await click("Undo");
      await p.waitForSelector("#preview canvas");
      assert.equal(await p.locator("#filters .active").innerText(), "Original");
      await saved();
      await p.click("#plus");
      const camera = p.locator("#modal .add-choice").first();
      await camera.hover();
      assert.equal(await camera.getAttribute("data-shortcut"), "C");
      assert(!(await p.locator("#tip").isVisible()));
      assert.equal(await camera.getAttribute("title"), null);
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      console.log(engine.name(), "recovery passed");
    } finally {
      await browser.close();
    }
  }
});
