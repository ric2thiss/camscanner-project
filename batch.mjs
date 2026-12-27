import { PDFDocument } from "pdf-lib";
import { unzipSync } from "fflate";
import { chromium, webkit } from "playwright";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { withTestSite } from "./test-site.mjs";

await withTestSite(async (siteUrl) => {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const context = await browser.newContext({
        viewport: { width: 375, height: 760 },
        reducedMotion: "reduce",
      });
      const p = await context.newPage();
      p.setDefaultTimeout(20000);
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
      for (const n of [3, 1]) await p.getByLabel("Select page " + n).check();
      await click("Rotate selected pages");
      await p.waitForSelector("#preview canvas");
      const file = async (name) => {
        const event = p.waitForEvent("download");
        await click(name);
        return readFile(await (await event).path());
      };
      await click("Save");
      const saved = JSON.parse(await file("Download editable project"));
      assert.deepEqual(
        saved.pages.map((x) => x.turn),
        [1, 0, 1],
      );
      await click("Export");
      await click("Selected pages in one PDF");
      const merged = await PDFDocument.load(
        await file("Download " + saved.name + "-selected.pdf"),
      );
      assert.equal(merged.getPageCount(), 2);
      assert(
        merged.getPages().every((page) => page.getWidth() > page.getHeight()),
      );
      await click("Export");
      await click("Separate PDFs · ZIP");
      const zip = unzipSync(
        await file("Download " + saved.name + "-selected.zip"),
      );
      assert.deepEqual(Object.keys(zip), ["document-1.pdf", "document-3.pdf"]);
      await click("Export");
      await click("Individual PDF files");
      for (const name of Object.keys(zip)) {
        assert.equal(
          (
            await PDFDocument.load(await file("Download " + name))
          ).getPageCount(),
          1,
        );
      }
      assert.equal(await p.getByText("Download document-2.pdf").count(), 0);
      await click("Close");
      const chunks = [];
      if (!process.env.LIVE_TRANSFER)
        await context.route("**/api/transfer", (route) => {
          const { op, index, data } = route.request().postDataJSON();
          if (op === "write") chunks[index] = data;
          return route.fulfill({
            json:
              op === "read"
                ? { count: chunks.length, data: chunks[index] }
                : { expires: Date.now() + 600000, remaining: 600 },
          });
        });
      await p.click("#share");
      await click("Create share link");
      const link = await p
        .getByLabel("Share link", { exact: true })
        .inputValue();
      const receiver = await p.context().newPage();
      await receiver.goto(link);
      await receiver.waitForSelector("#pages img", { timeout: 20000 });
      assert.equal(await receiver.locator("#pages img").count(), 2);
      await receiver.close();
      await click("Close");
      p.once("dialog", (d) => d.dismiss());
      await click("Delete selected pages");
      assert.equal(await p.locator("#pages img").count(), 3);
      p.once("dialog", (d) => d.accept());
      await click("Delete selected pages");
      await click("Save");
      const left = JSON.parse(await file("Download editable project"));
      assert.deepEqual(left.pages, [saved.pages[1]]);
      console.log(engine.name(), "passed");
    } finally {
      await browser.close();
    }
  }
});
