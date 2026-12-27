import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import transfer from "./api/transfer.js";
import { readProject } from "./project-import.js";

const id = "wavescan-" + randomBytes(32).toString("hex");
async function status(body, method = "POST", type = "application/json") {
  const response = { setHeader() {}, end() {} };
  await transfer({ method, headers: { "content-type": type }, body }, response);
  return response.statusCode;
}

test("rejects invalid requests before accessing storage", async () => {
  assert.equal(await status({}, "GET"), 405);
  assert.equal(await status({}, "POST", "text/plain"), 415);
  assert.equal(await status("{"), 400);
  assert.equal(await status(" ".repeat(1450001)), 413);
  assert.equal(await status({ op: "read", id, index: -1 }), 400);
  assert.equal(await status({ op: "write", id, index: 96 }), 400);
});

test("only the owner can update or revoke an upload", async () => {
  const owner = randomBytes(32).toString("hex");
  assert.equal(await status({ op: "create", id, count: 1, owner }), 200);
  for (const op of ["write", "publish", "revoke"]) {
    assert.equal(
      await status({ op, id, index: 0, data: "YQ==", owner: "a".repeat(64) }),
      403,
    );
  }
  assert.equal(
    await status({ op: "write", id, index: 0, data: "YQ=", owner }),
    400,
  );
  assert.equal(await status({ op: "revoke", id, owner }), 200);
});

test("invalid archives fail before decoding or loading external images", async () => {
  const state = { name: "Scan", pages: [], index: 0, selected: [] };
  const valid = { timeline: [state], images: [], cursor: 0 };
  assert.equal((await readProject(valid)).project.name, "Scan");
  for (const record of [
    null,
    { ...valid, cursor: -1 },
    { ...valid, cursor: 1 },
    {
      ...valid,
      timeline: [{ ...state, pages: [{ src: 0 }], selected: [true] }],
    },
    {
      name: "Scan",
      pages: [{ src: "https://example.org/image.jpg", turn: 0, filter: 0 }],
    },
  ]) {
    await assert.rejects(readProject(record), /Could not open this project/);
  }
});

import { validateScan, readPart } from "./scan-validation.js";
test("scan validation rejects non-JPEG data and out-of-range frames", () => {
  const jpeg = (hex) =>
    "data:image/jpeg;base64," + Buffer.from(hex, "hex").toString("base64");
  assert.throws(() => validateScan(jpeg("89504e47")));
  assert.throws(() => validateScan(jpeg("ffd8ffc0001108ffffffff")));
  assert.throws(() => validateScan(jpeg("ffd8ffda")));
});
test("transfer size and part count must agree", () => {
  const part = { data: "YQ==", count: 1 };
  assert.equal(readPart(part, 0, 1)[0], 97);
  assert.throws(() => readPart({ ...part, count: 97 }, 0, 1));
  assert.throws(() => readPart({ ...part, count: 3 }, 1, 2));
  assert.throws(() => readPart({ ...part, count: 2 }, 0, 1));
});
test("cross-site transfer requests are refused", async () => {
  const response = { setHeader() {}, end() {} };
  await transfer(
    { method: "POST", headers: { "sec-fetch-site": "cross-site" } },
    response,
  );
  assert.equal(response.statusCode, 403);
});

test("OAuth configuration has no deployment-origin fallback", async () => {
  const source = await import("node:fs/promises").then((fs) =>
    fs.readFile("drive.js", "utf8"),
  );
  assert.match(source, /import\.meta\.env\.VITE_GOOGLE_CLIENT_ID/);
  assert.doesNotMatch(source, /camscanner-project\.vercel\.app/);
  assert.doesNotMatch(source, /765996443497/);
});
