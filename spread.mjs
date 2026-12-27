import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
import { withTestSite } from "./test-site.mjs";

await withTestSite(async (siteUrl) => {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
      });
      page.setDefaultTimeout(8000);
      await page.goto(siteUrl);
      await page.click("#newScan");
      const data = await page.evaluate(() => {
        const c = document.createElement("canvas");
        c.width = 1200;
        c.height = 800;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#302818";
        ctx.fillRect(0, 0, 1200, 800);
        for (let y = 80; y < 720; y++) {
          const t = Math.max(0, 1 - Math.abs(y - 400) / 160);
          const x = 530 + (y - 400) * 0.05 + 32 * t * t * (3 - 2 * t);
          const grad = ctx.createLinearGradient(x - 90, 0, x + 90, 0);
          grad.addColorStop(0, "#f5f5f5");
          grad.addColorStop(0.5, "#555");
          grad.addColorStop(1, "#f5f5f5");
          ctx.fillStyle = grad;
          ctx.fillRect(80, y, 1040, 1);
        }
        ctx.fillStyle = "red";
        ctx.fillRect(140, 140, 90, 90);
        ctx.fillStyle = "blue";
        ctx.fillRect(900, 140, 90, 90);
        ctx.fillStyle = "black";
        for (let y = 260; y < 660; y += 30) {
          ctx.fillRect(130, y, 350, 4);
          ctx.fillRect(610, y, 450, 4);
        }
        if (navigator.mediaDevices)
          navigator.mediaDevices.getUserMedia = async () => {
            setInterval(() => ctx.fillRect(150, 260, 20, 2), 100);
            return c.captureStream(10);
          };
        return c.toDataURL();
      });
      if (engine === chromium) {
        await page.click("#camera");
        await page.getByLabel("Book mode").check();
      } else {
        await page.click("#plus");
        const chooser = page.waitForEvent("filechooser");
        await page.getByText("Import open book").click();
        await (
          await chooser
        ).setFiles({
          name: "book.png",
          mimeType: "image/png",
          buffer: Buffer.from(data.split(",")[1], "base64"),
        });
      }
      const preview = page.locator(".spine-review canvas");
      await preview.waitFor();
      assert.equal(await page.innerText("#count"), "0");
      const rect = await preview.boundingBox();
      const x = rect.x + (rect.width * 530) / 1200,
        y = rect.y + rect.height / 2;
      if (engine === chromium) {
        await page.mouse.move(x + 9, y);
        await page.mouse.down();
        await page.mouse.move(x + 10, y);
        await page.mouse.up();
        await page.getByText("Remove point", { exact: true }).click();
        await page.mouse.click(x, y);
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 9, y, { steps: 4 });
        await page.mouse.up();
      }
      await page.getByText("Split pages", { exact: true }).click();
      await page.waitForSelector("#preview canvas");
      assert.equal(await page.innerText("#count"), "2");
      for (let side = 0; side < 2; side++) {
        if (side) await page.getByTitle("Page 2", { exact: true }).click();
        const result = await page
          .locator("#preview canvas")
          .evaluate((c, side) => {
            const ctx = c.getContext("2d"),
              w = c.width,
              h = c.height;
            const sample = (x, y) =>
              Array.from(ctx.getImageData(x, y, 1, 1).data);
            return {
              w,
              h,
              marker: sample(side ? w - 160 : 100, 100),
              paper: sample(side ? 14 : w - 14, 100),
              ink: Math.min(
                ...Array.from(
                  { length: 40 },
                  (_, y) => sample(side ? 120 : w - 110, 200 + y)[0],
                ),
              ),
            };
          }, side);
        console.log(result);
        assert(Math.abs(result.w - (side ? 606 : 466)) < 25);
        assert(
          result.marker[side ? 2 : 0] > 220 && result.marker[side ? 0 : 2] < 50,
        );
        assert(result.paper[0] > 210 && result.ink < 50);
        await page.getByTitle("Adjust corners").click();
        const handle = page.getByLabel((side ? "Left" : "Right") + " edge 4", {
          exact: true,
        });
        await handle.waitFor();
        const fraction = await handle.evaluate((el) =>
          parseFloat(el.style.left),
        );
        assert(Math.abs(fraction - (530 / 1200 + 9 / rect.width) * 100) < 1);
        await page.getByTitle("Cancel").click();
      }
    } finally {
      await browser.close();
    }
  }
});
