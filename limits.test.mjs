import assert from "node:assert/strict";
import test from "node:test";
import { makeLimiter } from "./rate-limit.js";
import transfer from "./api/transfer.js";
import { randomBytes } from "node:crypto";

test("fixed windows isolate clients and reset on time", () => {
  const { take } = makeLimiter();
  assert.equal(take("client1", 1, 60, 0), 0);
  assert.equal(take("client1", 1, 60, 1001), 59);
  assert.equal(take("client2", 1, 60, 1001), 0);
  assert.equal(take("client1", 1, 60, 60000), 0);
});

test("parallel attempts serialize and a new instance sees the cache", async () => {
  const cache = new Map();
  const limiter = makeLimiter();
  const waits = await Promise.all(
    Array.from({ length: 12 }, () => limiter.shared(cache, "user", 10, 600)),
  );
  assert.equal(waits.filter((wait) => !wait).length, 10);
  assert.equal(cache.get("user").count, 10);
  assert.ok((await makeLimiter().shared(cache, "user", 10, 600)) > 0);
});

test("share creation returns retry information and leaves revocation available", async () => {
  const owner = randomBytes(32).toString("hex");
  const created = [];
  async function call(op, id) {
    const headers = {};
    const res = {
      setHeader(k, v) {
        headers[k] = v;
      },
      end(value) {
        this.json = JSON.parse(value);
      },
    };
    await transfer(
      {
        socket: { remoteAddress: "192.0.2.7" },
        method: "POST",
        headers: { "content-type": "application/json" },
        body: { id, op, owner, count: 1 },
      },
      res,
    );
    return { ...res, headers };
  }
  for (let i = 0; i < 11; i++) {
    const id = "wavescan-" + randomBytes(32).toString("hex");
    const response = await call("create", id);
    if (i < 10) {
      assert.equal(response.statusCode, 200);
      created.push(id);
    } else {
      assert.equal(response.statusCode, 429);
      assert.ok(
        response.json.retryAfter > 0 && response.json.retryAfter <= 600,
      );
      assert.equal(
        Number(response.headers["Retry-After"]),
        response.json.retryAfter,
      );
    }
  }
  for (const id of created)
    assert.equal((await call("revoke", id)).statusCode, 200);
});
