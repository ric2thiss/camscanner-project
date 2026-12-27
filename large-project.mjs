import { chromium } from "playwright";
import assert from "node:assert/strict";
import { withTestSite } from "./test-site.mjs";

await withTestSite(
  async (siteUrl) => {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.goto(siteUrl);
      await page.waitForSelector("#splash", { state: "hidden" });
      const stats = await page.evaluate(async () => {
        const { db, archive, listProjects } = await import("/autosave.js");
        const c = document.createElement("canvas");
        c.width = 800;
        c.height = 1000;
        const ctx = c.getContext("2d");
        const pixels = ctx.createImageData(800, 1000);
        for (let i = 0; i < pixels.data.length; i += 4) {
          pixels.data[i] =
            pixels.data[i + 1] =
            pixels.data[i + 2] =
              Math.random() * 255;
          pixels.data[i + 3] = 255;
        }
        ctx.putImageData(pixels, 0, 0);
        const pages = [];
        for (let i = 0; i < 24; i++) {
          ctx.fillStyle = "white";
          ctx.fillRect(0, 0, 800, 110);
          ctx.fillStyle = "black";
          ctx.font = "50px sans-serif";
          ctx.fillText("Page " + (i + 1), 20, 75);
          pages.push({
            src: c.toDataURL("image/jpeg", 0.82),
            turn: 0,
            filter: 0,
          });
        }
        const state = {
          name: "Test batch",
          pages,
          index: 0,
          selected: pages.map(() => false),
        };
        const record = archive(
          { id: Date.now(), name: state.name },
          Array(40).fill(state),
          state,
          [],
        );
        await db("put", record);
        const rows = await listProjects();
        return {
          size: record.images.reduce((sum, i) => sum + i.length, 0),
          metadata: JSON.stringify(rows).length,
          count: rows[0].count,
        };
      });
      console.log(stats);
      assert.equal(stats.count, 24);
      assert(stats.metadata < 1000 && stats.size > 10000000);
      await page.reload();
      await page.click(".saved-open");
      await page.waitForSelector("#preview canvas");
      assert.equal(await page.locator("#pages img").count(), 24);
      assert(await page.locator("#undo").isEnabled());
      await page.click("#share");
      await page.getByText("Create share link").click();
      const link = await page
        .getByLabel("Share link", { exact: true })
        .inputValue({ timeout: 90000 });
      const receiver = await browser.newPage();
      await receiver.goto(link);
      await receiver.waitForFunction(
        () => document.querySelector("#count").innerText === "24",
        null,
        { timeout: 90000 },
      );
      console.log("24-page transfer passed");
    } finally {
      await browser.close();
    }
  },
  { localOnly: true },
);
