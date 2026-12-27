import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
import { withTestSite } from "./test-site.mjs";

await withTestSite(async (siteUrl) => {
  for (const engine of [chromium, webkit]) {
    const b = await engine.launch();
    try {
      const p = await b.newPage();
      await p.goto(siteUrl);
      const result = await p.evaluate(async () => {
        const { detect, straighten } = await import("/scanner.js");
        const curved = document.createElement("canvas");
        curved.width = curved.height = 200;
        const brush = curved.getContext("2d");
        brush.fillStyle = "white";
        brush.beginPath();
        brush.moveTo(0, 0);
        brush.quadraticCurveTo(100, 60, 200, 0);
        brush.lineTo(200, 200);
        brush.lineTo(0, 200);
        brush.fill();
        const flat = straighten(
          curved,
          [
            [0, 0],
            [200, 0],
            [200, 200],
            [0, 200],
          ],
          [
            [
              [0.25, 0.1125],
              [0.5, 0.15],
              [0.75, 0.1125],
            ],
            [],
            [],
            [],
          ],
        );
        if (flat.getContext("2d").getImageData(100, 2, 1, 1).data[0] < 240)
          throw Error("Curved background remained");
        const c = document.createElement("canvas");
        c.width = 900;
        c.height = 700;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#453824";
        ctx.fillRect(0, 0, 900, 700);
        if (detect(c)) throw Error("blank");
        ctx.fillStyle = "white";
        ctx.beginPath();
        for (const point of [
          [210, 70],
          [690, 120],
          [780, 620],
          [120, 600],
        ])
          ctx.lineTo(...point);
        ctx.fill();
        ctx.fillStyle = "black";
        for (let y = 170; y < 550; y += 22) ctx.fillRect(250, y, 340, 5);
        const q = detect(c),
          out = straighten(c, q);
        const data = out
          .getContext("2d")
          .getImageData(0, 0, out.width, out.height).data;
        let dark = 0;
        for (let i = 0; i < data.length; i += 4) {
          const x = (i / 4) % out.width,
            y = Math.floor(i / 4 / out.width);
          if (
            (!x || !y || x === out.width - 1 || y === out.height - 1) &&
            data[i] < 200
          )
            dark++;
        }
        const page = ctx.getImageData(0, 0, c.width, c.height);
        window.showPaper = (visible) => {
          if (visible) ctx.putImageData(page, 0, 0);
          else ctx.fillRect(0, 0, c.width, c.height);
        };
        if (navigator.mediaDevices)
          navigator.mediaDevices.getUserMedia = async () => {
            setInterval(() => ctx.fillRect(300, 170, 20, 2), 100);
            return c.captureStream(10);
          };
        return { q, width: out.width, height: out.height, dark };
      });
      console.log(result);
      assert(result.dark < 10 && Math.abs(result.width - 660) < 10);
      if (engine === chromium) {
        p.setDefaultTimeout(6000);
        await p.click("#newScan");
        await p.click("#camera");
        await p.waitForSelector("text=Edges detected");
        await p.waitForSelector("dialog", { state: "hidden" });
        await p.waitForFunction(
          () => document.querySelector("#preview canvas")?.width < 680,
        );
        await p.setViewportSize({ width: 375, height: 760 });
        await p.getByTitle("Adjust corners").click();
        const handle = p.getByLabel("Top left corner");
        const rect = await handle.boundingBox();
        const frame = await p.locator(".corner-frame").boundingBox();
        assert(
          frame.width > 200 &&
            Math.abs(frame.width / frame.height - 900 / 700) < 0.01,
        );
        await p.mouse.move(rect.x + 22, rect.y + 22);
        await p.mouse.down();
        await p.mouse.move(rect.x + 52, rect.y + 52, { steps: 5 });
        assert(await p.locator(".loupe").isVisible());
        await p.mouse.up();
        await p.waitForSelector(".loupe", { state: "hidden" });
        await p.getByTitle("Bend edges").click();
        const edge = p.getByLabel("Top edge", { exact: true });
        await edge.press("Shift+ArrowDown");
        const bent = await edge.boundingBox();
        await p.getByTitle("Apply corners").click();
        await p.waitForFunction(
          () => document.querySelector("#preview canvas")?.height < 520,
        );
        await p.getByTitle("Adjust corners").click();
        assert(Math.abs((await edge.boundingBox()).y - bent.y) < 2);
        assert(Math.abs((await handle.boundingBox()).x - rect.x - 30) < 2);
        await p.setViewportSize({ width: 1280, height: 900 });
        const corner = await handle.boundingBox();
        const mid = await edge.boundingBox();
        await p.mouse.click(
          (corner.x + mid.x + 37) / 2,
          (corner.y + mid.y + 37) / 2,
        );
        await p.getByLabel("Top edge 1").press("Shift+ArrowDown");
        await p.getByTitle("Apply corners").click();
        await p.getByTitle("Adjust corners").click();
        await p.getByLabel("Top edge 1").click();
        await p.getByTitle("Remove point").click();
        await edge.waitFor();
        await p.getByTitle("Cancel").click();
        await p.getByTitle("Reset page").click();
        await p.waitForFunction(
          () => document.querySelector("#preview canvas")?.width === 900,
        );
        await p.getByTitle("Scan next page").click();
        await p.getByLabel("Multiple pages").check();
        await p.waitForSelector("text=Page saved");
        await p.waitForTimeout(1900);
        assert.equal(await p.locator("#count").innerText(), "2");
        await p.evaluate(() => window.showPaper(false));
        await p.waitForSelector("text=Ready for the next page");
        await p.evaluate(() => window.showPaper(true));
        await p.waitForSelector("text=Done (3 pages)");
        await p.click("text=Done");
        await p.getByTitle("Scan next page").click();
        await p.getByLabel("Auto capture").uncheck();
        await p.waitForSelector("text=Edges detected");
        await p.waitForTimeout(1400);
        assert.equal(await p.locator("#count").innerText(), "3");
        await p.getByRole("button", { name: "Capture page" }).click();
        await p.waitForSelector("dialog", { state: "hidden" });
        assert.equal(await p.locator("#count").innerText(), "4");
        await p.evaluate(() => window.showPaper(false));
        await p.getByTitle("Scan next page").click();
        await p.waitForSelector("text=No edges detected");
        await p.waitForTimeout(1200);
        assert.equal(await p.locator("#count").innerText(), "4");
        await p.getByRole("button", { name: "Capture page" }).click();
        await p.waitForSelector(".corner-frame button");
        assert.equal(
          await p.locator(".corner-frame button:visible").count(),
          4,
        );
        assert.equal(await p.locator("dialog").isVisible(), false);
        for (const name of [
          "Top left",
          "Bottom left",
          "Top right",
          "Bottom right",
        ]) {
          await p
            .getByLabel(name + " corner")
            .press(
              name.endsWith("left") ? "Shift+ArrowRight" : "Shift+ArrowLeft",
            );
        }
        await p.getByTitle("Apply corners").click();
        await p.waitForFunction(
          () => document.querySelector("#preview canvas")?.width === 880,
        );
        assert.equal(await p.locator("#count").innerText(), "5");
      }
    } finally {
      await b.close();
    }
  }
});
