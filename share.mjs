import { chromium } from "playwright";
import assert from "node:assert/strict";
import { withTestSite } from "./test-site.mjs";

await withTestSite(async (siteUrl) => {
  const browser = await chromium.launch();
  try {
    const sender = await browser.newPage(),
      receiver = await browser.newPage();
    for (const p of [sender, receiver]) {
      p.setDefaultTimeout(20000);
      p.on("response", (response) => {
        if (response.url().endsWith("/api/transfer"))
          console.log(response.request().postDataJSON().op, response.status());
      });
      p.on("pageerror", (e) => console.log(e.message));
      p.on("console", (m) => {
        if (m.type() === "error") console.log(m.text().slice(0, 100));
      });
    }
    await sender.goto(siteUrl);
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
    await sender.getByLabel("Link lifetime").selectOption("86400");
    await sender.getByText("Create share link").click();
    const link = await sender
      .getByLabel("Share link", { exact: true })
      .inputValue();
    const code = await sender.locator(".transfer-code").innerText();
    const mail = decodeURIComponent(
      await sender.locator("a.email").getAttribute("href"),
    );
    assert(
      mail.startsWith("mailto:") && mail.includes(code) && mail.includes(link),
    );
    await sender.close();
    await receiver.goto(link);
    await receiver.waitForFunction(
      () => document.querySelector("#count").innerText === "2",
    );
    await receiver.goto(siteUrl);
    await receiver.reload();
    await receiver.click("#receive");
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
    await receiver.click("#share");
    await receiver.getByText("Create share link").click();
    const revoked = await receiver
      .getByLabel("Share link", { exact: true })
      .inputValue();
    await receiver.getByRole("button", { name: "Stop sharing" }).click();
    await receiver.getByText("Sharing stopped").waitFor();
    const check = await browser.newPage();
    await check.goto(revoked);
    await check.getByText("Transfer unavailable").waitFor({ timeout: 12000 });
    console.log("Revocation passed");
  } finally {
    await browser.close();
  }
});
