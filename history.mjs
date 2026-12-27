import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
import { withTestSite } from "./test-site.mjs";

await withTestSite(async (siteUrl) => {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const mobile = engine === webkit;
      const p = await browser.newPage({
        viewport: mobile
          ? { width: 440, height: 850 }
          : { width: 1300, height: 1180 },
        reducedMotion: "reduce",
      });
      p.setDefaultTimeout(10000);
      await p.goto(siteUrl);
      await p.waitForSelector("#splash", { state: "hidden" });
      const buffer = await p.screenshot();
      await p.setInputFiles(
        "#images",
        [1, 2, 3, 4].map((i) => ({
          name: i + ".png",
          mimeType: "image/png",
          buffer,
        })),
      );
      const click = (name) =>
        p.getByRole("button", { name, exact: true }).click();
      await p.waitForSelector(".page-item:nth-child(4)");
      await p.click("#plus");
      const book = p
        .locator("#modal button")
        .filter({ hasText: "Scan open book" });
      await book.hover();
      assert(!(await p.locator("#tip").isVisible()));
      assert.equal(await book.getAttribute("data-shortcut"), "B");
      assert.equal(await book.getAttribute("title"), null);
      await click("Close");
      await click("Page 1");
      await click("Rotate");
      for (const n of [1, 3]) await p.getByLabel("Select page " + n).check();
      const selected = () =>
        p
          .locator("#pages input")
          .evaluateAll((items) =>
            items.flatMap((el, i) => (el.checked ? [i + 1] : [])),
          );
      const thumb = () =>
        p
          .locator("#pages img")
          .evaluateAll((items) => items.map((el) => el.src));
      await p.waitForSelector("#preview canvas");
      const before = await thumb();
      const a = await p.locator(".page-grip").first().boundingBox(),
        b = await p.locator(".page-item").last().boundingBox();
      await p.mouse.move(a.x + 12, a.y + 12);
      await p.mouse.down();
      const strip = await p.locator("#pages").boundingBox();
      await p.mouse.move(
        mobile ? strip.x + strip.width - 6 : b.x + b.width * 0.8,
        b.y + b.height * 0.8,
        { steps: 10 },
      );
      await p.waitForSelector(".insert-after", { timeout: 3000 });
      await p.mouse.up();
      await p.waitForSelector("#preview canvas");
      assert.deepEqual(await selected(), [3, 4]);
      assert((await thumb())[2] === before[0]);
      await p.keyboard.press("Control+z");
      assert.deepEqual(await selected(), [1, 3]);
      await p.keyboard.press("Control+Shift+z");
      assert.deepEqual(await selected(), [3, 4]);
      await click("Grayscale");
      await p.waitForSelector("#modal", { state: "hidden" });
      await click("Rotate selected pages");
      await p.waitForSelector("#modal", { state: "hidden" });
      p.once("dialog", (d) => d.accept());
      await click("Delete selected pages");
      assert.equal((await thumb()).length, 2);
      await click("Undo");
      assert.deepEqual(await selected(), [3, 4]);
      await click("Redo");
      assert.equal((await thumb()).length, 2);
      for (let i = 0; i < 4; i++) await click("Undo");
      await p.waitForSelector("#preview canvas");
      assert.deepEqual(await selected(), [1, 3]);
      assert((await thumb()).every((src, i) => src === before[i]));
      await click("Enhance");
      await p.waitForSelector("#modal", { state: "hidden" });
      assert(await p.locator("#redo").isDisabled());
      console.log(engine.name(), "passed");
    } finally {
      await browser.close();
    }
  }
});
