import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
import { withTestSite } from "./test-site.mjs";

await withTestSite(
  async (siteUrl) => {
    for (const engine of [chromium, webkit]) {
      const browser = await engine.launch();
      try {
        let record,
          original,
          revision = 0,
          creating = false,
          metadata,
          version = 0;
        const file = () => ({
          id: original ? "separate-file" : "test-file",
          headRevisionId: String(revision),
          appProperties: metadata?.appProperties,
          version: String(version),
          name: "Sample.wavescan",
          modifiedTime: new Date().toISOString(),
        });
        async function device() {
          const p = await browser.newPage({
            viewport: { width: 375, height: 800 },
            reducedMotion: "reduce",
          });
          p.setDefaultTimeout(12000);
          await p.route("https://accounts.google.com/gsi/client", (r) =>
            r.fulfill({
              contentType: "application/javascript",
              body: 'window.google={accounts:{oauth2:{hasGrantedAllScopes:()=>true,initTokenClient:options=>({requestAccessToken:()=>options.callback({access_token:"mock",expires_in:3600})})}}}',
            }),
          );
          await p.route("https://www.googleapis.com/**", async (r) => {
            const req = r.request(),
              url = new URL(req.url());
            const headers = {
              "Access-Control-Allow-Origin": "*",
              "Access-Control-Expose-Headers": "Location, ETag",
              "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH",
              "Access-Control-Allow-Headers":
                "authorization,content-type,x-upload-content-length,x-upload-content-type,if-match",
            };
            if (req.method() === "OPTIONS")
              return r.fulfill({ headers, status: 204 });
            assert.equal(req.headers().authorization, "Bearer mock");
            if (url.searchParams.has("uploadType")) {
              creating = req.method() === "POST";
              metadata = req.postDataJSON();
              if (req.method() === "POST")
                assert.deepEqual(req.postDataJSON().parents, ["appDataFolder"]);
              return r.fulfill({
                headers: {
                  ...headers,
                  Location: "https://www.googleapis.com/session",
                },
              });
            }
            if (req.method() === "PUT") {
              if (!creating)
                assert.equal(req.headers()["if-match"], '"' + revision + '"');
              if (creating && record) original = record;
              record = req.postDataJSON();
              version++;
              revision++;
            }
            const json = url.searchParams.has("spaces")
              ? { files: [file()] }
              : url.searchParams.has("alt")
                ? record
                : file();
            return r.fulfill({
              headers: { ...headers, ETag: '"' + revision + '"' },
              json,
            });
          });
          await p.goto(siteUrl);
          await p.waitForSelector("#splash", { state: "hidden" });
          return p;
        }
        let p = await device();
        const click = (name) =>
          p.getByRole("button", { name, exact: true }).click();
        await p.setInputFiles("#images", {
          name: "scan.png",
          mimeType: "image/png",
          buffer: await p.screenshot(),
        });
        await p.waitForSelector("#preview canvas");
        await click("Save");
        await click("Google Drive autosave");
        await click("Connect Google Drive");
        await click("Enable Drive autosave");
        await click("Sync now");
        await click("Close");
        await click("Grayscale");
        await click("Rotate");
        await click("Undo");
        const synced = () =>
          p
            .locator("#driveStatus")
            .filter({ hasText: "Drive synced" })
            .waitFor();
        await synced();
        assert.equal(record.timeline[record.cursor].pages[0].filter, 2);
        assert.equal(record.timeline[record.cursor + 1].pages[0].turn, 1);
        await p.close();
        p = await device();
        await click("Google Drive");
        await click("Connect Google Drive");
        await p.click(".drive-file");
        await synced();
        version++;
        await click("Redo");
        await synced();
        assert.equal(original, undefined);
        assert.equal(record.timeline[record.cursor].pages[0].turn, 1);
        version++;
        revision++;
        record.timeline[record.cursor].name = record.name = "Other device";
        record.timeline[record.cursor].pages[0].filter = 4;
        const remote = structuredClone(record);
        await click("Undo");
        await synced();
        assert.deepEqual(original, remote);
        assert.ok(metadata.appProperties.waveCopy);
        assert.equal(record.timeline[record.cursor].pages[0].filter, 2);
        assert.equal(record.timeline[record.cursor].pages[0].turn, 0);
        assert.equal(record.timeline[record.cursor + 1].pages[0].turn, 1);
        await p.close();
        p = await device();
        await click("Google Drive");
        await click("Connect Google Drive");
        await p.click(".drive-file");
        await synced();
        await click("Redo");
        await synced();
        assert.deepEqual(original, remote);
        assert.equal(creating, false);
        assert.equal(record.timeline[record.cursor].pages[0].turn, 1);
        console.log(
          engine.name(),
          "simulated Drive autosave, restore, redo and conflict passed",
        );
      } finally {
        await browser.close();
      }
    }
  },
  {
    localOnly: true,
    define: {
      "import.meta.env.VITE_GOOGLE_CLIENT_ID": JSON.stringify(
        "test.apps.googleusercontent.com",
      ),
    },
  },
);
