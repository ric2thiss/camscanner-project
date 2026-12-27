import assert from "node:assert/strict";
import transfer from "./api/transfer.js";
import { randomBytes } from "node:crypto";
const original = Date.now;
try {
  let now = original();
  Date.now = () => now;
  for (const duration of [600, 1800, 3600, 86400, 86401]) {
    const id = "wavescan-" + randomBytes(32).toString("hex"),
      owner = randomBytes(32).toString("hex");
    async function call(op) {
      const res = {
        setHeader() {},
        end(body) {
          this.body = JSON.parse(body);
        },
      };
      await transfer(
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: { op, id, duration, owner, data: "YQ==", index: 0, count: 1 },
        },
        res,
      );
      return res;
    }
    const result = await call("create");
    if (duration > 86400) {
      assert.equal(result.statusCode, 400);
      continue;
    }
    assert.equal(result.statusCode, 200);
    assert.equal((await call("write")).statusCode, 200);
    now += 25000;
    const published = await call("publish");
    assert.equal(published.body.expires, now + duration * 1000);
    now += duration * 1000 - 1;
    assert.equal((await call("read")).statusCode, 200);
    now++;
    assert.equal((await call("read")).statusCode, 404);
    console.log("Expiry passed", duration);
  }
} finally {
  Date.now = original;
}
