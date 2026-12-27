import { chromium } from "playwright";
import assert from "node:assert/strict";
import { withTestSite } from "./test-site.mjs";

await withTestSite(async (siteUrl) => {
  const browser = await chromium.launch();
  try {
    const p = await browser.newPage();
    p.setDefaultTimeout(10000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const stream = document.createElement("canvas").captureStream();
        window.track = stream.getTracks()[0];
        return stream;
      };
      HTMLMediaElement.prototype.play = async () => {
        throw new Error("Playback failure");
      };
      IDBObjectStore.prototype.put = () => {
        throw new DOMException("Full", "QuotaExceededError");
      };
    });
    await p.goto(siteUrl);
    await p.getByRole("button", { name: "New project", exact: true }).click();
    await p.locator("#camera").click();
    await p.getByText("Camera unavailable", { exact: true }).waitFor();
    assert.equal(await p.evaluate(() => window.track.readyState), "ended");
    await p.keyboard.press("Escape");
    await p.setInputFiles("#images", {
      name: "scan.png",
      mimeType: "image/png",
      buffer: await p.screenshot(),
    });
    await p.locator("#saveStatus.failed").waitFor();
    await p.setInputFiles("#file", {
      name: "invalid.wavescan",
      mimeType: "application/json",
      buffer: Buffer.from("{}"),
    });
    await p.getByText("Choose a valid .wavescan project file").waitFor();
    assert.equal(await p.locator(".page-item").count(), 1);
    assert.deepEqual(errors, []);
    console.log("Playback, storage and import failure handling passed");
  } finally {
    await browser.close();
  }
});
