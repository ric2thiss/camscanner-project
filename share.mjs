import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch();
try {
  const sender = await browser.newPage(),
    receiver = await browser.newPage();
  await sender.addInitScript(() => {
    const Socket = window.WebSocket;
    window.WebSocket = class extends Socket {
      constructor(...args) {
        super(...args);
        if (this.url.includes("peerjs.com")) window.testSocket = this;
      }
    };
  });
  const url = process.env.SCAN_URL || "http://localhost:5173/";
  for (const p of [sender, receiver]) {
    p.setDefaultTimeout(20000);
    p.on("pageerror", (e) => console.log(e.message));
    p.on("console", (m) => {
      if (m.type() === "error") console.log(m.text().slice(0, 100));
    });
  }
  await sender.goto(url);
  await sender.waitForSelector("#splash", { state: "hidden" });
  const sample = await sender.screenshot();
  await sender.setInputFiles(
    "#images",
    [1, 2].map((i) => ({
      name: i + ".png",
      mimeType: "image/png",
      buffer: sample,
    })),
  );
  await sender.waitForFunction(
    () => document.querySelector("#count").innerText === "2",
  );
  await sender.click("#share");
  await sender.getByText("Create share link").click();
  const link = await sender
    .getByLabel("Share link", { exact: true })
    .inputValue();
  const code = await sender.locator(".transfer-code").innerText();
  await sender.evaluate(() => window.testSocket.close());
  await sender.getByText(/Reconnecting…/).waitFor();
  await receiver.goto(link);
  await receiver.waitForFunction(
    () => document.querySelector("#count").innerText === "2",
  );
  await receiver.goto(url);
  await receiver.reload();
  await receiver.click("#share");
  await receiver.getByLabel("Share code").fill(code);
  await receiver.getByText("Open shared project").click();
  await receiver.waitForFunction(
    () => document.querySelector("#count").innerText === "2",
  );
  assert.equal(await receiver.locator("#pages img").count(), 2);
  await receiver.click("#exportBtn");
  await receiver.getByText("All pages in one PDF").click();
  const download = receiver.waitForEvent("download");
  await receiver.getByRole("button", { name: /Download .*pdf/ }).click();
  assert.equal((await download).suggestedFilename(), "Untitled scan.pdf");
  console.log("Link and code passed");
  await sender.getByRole("button",{name:"Stop sharing"}).click();
  await receiver.reload();
  await receiver.goto(link);
  await receiver.getByText(/Looking for the sender again/).waitFor();
  await receiver
    .getByRole("button", { name: "Try again" })
    .waitFor({ timeout: 45000 });
  await receiver.getByText("Enter another code").click();
  await receiver.getByLabel("Share code").waitFor();
  console.log("Closed sender and recovery controls passed");
} finally {
  await browser.close();
}
