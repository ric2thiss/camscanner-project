import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
import { withTestSite } from "./test-site.mjs";

await withTestSite(async (siteUrl) => {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage();
      await page.goto(siteUrl);
      const results = await page.evaluate(async () => {
        const { detect, straighten } = await import("/scanner.js");
        return [0, 55, -55].map((bow) => {
          const c = document.createElement("canvas");
          c.width = 900;
          c.height = 800;
          const ctx = c.getContext("2d");
          ctx.fillStyle = "#332211";
          ctx.fillRect(0, 0, 900, 800);
          ctx.fillStyle = "white";
          ctx.beginPath();
          ctx.moveTo(130, 130);
          ctx.quadraticCurveTo(450, 130 + 2 * bow, 770, 130);
          ctx.lineTo(770, 670);
          ctx.quadraticCurveTo(450, 670 + 2 * bow, 130, 670);
          ctx.fill();
          ctx.strokeStyle = "black";
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.moveTo(155, 400 + bow * 0.15);
          ctx.quadraticCurveTo(450, 400 + bow * 1.85, 745, 400 + bow * 0.15);
          ctx.stroke();
          const shape = {},
            q = detect(c, shape);
          if (bow === 55) window.paper = c.toDataURL();
          if (!q) throw Error("missed " + bow);
          const out = straighten(c, q, shape.edgePoints),
            w = out.width,
            h = out.height;
          const pixels = out.getContext("2d").getImageData(0, 0, w, h).data;
          const lines = [];
          let bg = 0;
          for (let x = 0; x < w; x++) {
            for (const y of [0, h - 1]) if (pixels[(y * w + x) * 4] < 150) bg++;
            for (let y = 100; y < h - 100; y++)
              if (pixels[(y * w + x) * 4] < 100) {
                lines.push(y);
                break;
              }
          }
          return {
            bow,
            knots: shape.edgePoints?.map((e) => e.length),
            bg,
            range: Math.max(...lines) - Math.min(...lines),
            coverage: lines.length / w,
          };
        });
      });
      console.log(results);
      const data = await page.evaluate(() => window.paper);
      await page.setInputFiles("#images", {
        name: "book.png",
        mimeType: "image/png",
        buffer: Buffer.from(data.split(",")[1], "base64"),
      });
      await page.getByTitle("Adjust corners").click({ timeout: 5000 });
      await page
        .getByLabel("Top edge 1", { exact: true })
        .waitFor({ timeout: 5000 });
      assert.equal(await page.locator(".bend:visible").count(), 12);
      for (const result of results) {
        assert(result.bow ? result.knots[0] >= 3 : !result.knots);
        assert(result.coverage > 0.8 && result.range < 10 && result.bg < 40);
      }
    } finally {
      await browser.close();
    }
  }
});
