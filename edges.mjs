import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
for (const engine of [chromium, webkit]) {
  const b = await engine.launch();
  try {
    const p = await b.newPage();
    await p.goto("http://localhost:5173");
    const result = await p.evaluate(async () => {
      const { detect, straighten } = await import("/scanner.js");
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
      await p.click("#camera");
      await p.waitForSelector("text=Edges detected");
      await p.click("text=Capture page");
      await p.click("text=Done");
      await p.waitForFunction(
        () => document.querySelector("#preview canvas")?.width < 680,
      );
      await p.getByTitle("Reset page").click();
      await p.waitForFunction(
        () => document.querySelector("#preview canvas")?.width === 900,
      );
    }
  } finally {
    await b.close();
  }
}
