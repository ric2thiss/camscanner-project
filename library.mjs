import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
import { withTestSite } from "./test-site.mjs";

await withTestSite(async (siteUrl) => {
  for (const engine of [chromium, webkit]) {
    const b = await engine.launch();
    try {
      const p = await b.newPage({
        viewport: { width: 375, height: 760 },
        reducedMotion: "reduce",
      });
      p.setDefaultTimeout(6000);
      await p.goto(siteUrl);
      await p.waitForSelector("#newScan");
      await p.keyboard.press("n");
      await p.waitForSelector("#camera");
      const data = await p.evaluate(() => {
        const c = document.createElement("canvas");
        c.width = 800;
        c.height = 1000;
        const ctx = c.getContext("2d");
        const gradient = ctx.createLinearGradient(0, 0, 800, 0);
        gradient.addColorStop(0, "#989898");
        gradient.addColorStop(1, "#efefef");
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, 800, 1000);
        ctx.fillStyle = "#555";
        ctx.fillRect(100, 500, 600, 8);
        return c.toDataURL();
      });
      await p.setInputFiles("#images", {
        name: "sample.png",
        mimeType: "image/png",
        buffer: Buffer.from(data.split(",")[1], "base64"),
      });
      await p.waitForSelector("#zoom button");
      await p.keyboard.press("5");
      await p.waitForSelector("#zoom button");
      const preview = p.locator("#preview canvas");
      const pixels = await preview.evaluate((c) =>
        [100, 504].map(
          (y) => c.getContext("2d").getImageData(150, y, 1, 1).data[0],
        ),
      );
      assert(pixels[0] > 248 && pixels[1] < 80);
      const before = await preview.boundingBox();
      await p.keyboard.press("=");
      assert((await preview.boundingBox()).height > before.height * 1.2);
      await p.keyboard.press("0");
      await p.getByTitle("Rotate", { exact: true }).hover();
      assert.match(await p.locator("#tip").innerText(), /Rotate.*R/);
      await p.keyboard.press("Control+s");
      await p.getByRole("button", { name: "Save in this browser" }).click();
      await p.waitForSelector("#modal", { state: "hidden" });
      await p.keyboard.press("h");
      await p.locator("#search").fill("untitled");
      await p.click(".saved-open");
      await p.waitForSelector("#preview canvas");
      assert.equal(
        await p.locator("#filters .active").innerText(),
        "White paper",
      );
      console.log(
        engine.name(),
        "library, white paper, zoom and shortcuts passed",
      );
    } finally {
      await b.close();
    }
  }
});
