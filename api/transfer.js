import { clientKey, makeLimiter } from "../rate-limit.js";
import { getCache } from "@vercel/functions";
import { createHash } from "node:crypto";

const limiter = makeLimiter();
const MAX_REQUEST_BYTES = 1450000;
const OPERATIONS = new Set(["create", "read", "write", "publish", "revoke"]);
async function parseRequest(req) {
  let body = req.body;
  if (body === undefined) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      const bytes = Buffer.from(chunk);
      size += bytes.length;
      if (size > MAX_REQUEST_BYTES) return { error: 413 };
      chunks.push(bytes);
    }
    body = Buffer.concat(chunks);
  }
  if (Buffer.isBuffer(body) || typeof body === "string") {
    if (Buffer.byteLength(body) > MAX_REQUEST_BYTES) return { error: 413 };
    try {
      body = JSON.parse(body.toString());
    } catch {
      return { error: 400 };
    }
  }
  if (!body || typeof body !== "object" || Array.isArray(body))
    return { error: 400 };
  if (Buffer.byteLength(JSON.stringify(body)) > MAX_REQUEST_BYTES)
    return { error: 413 };
  if (
    !OPERATIONS.has(body.op) ||
    typeof body.id !== "string" ||
    !/^wavescan-[a-f0-9]{64}$/.test(body.id)
  )
    return { error: 400 };
  if (
    (body.op === "write" || body.op === "read") &&
    (!Number.isInteger(body.index) || body.index < 0 || body.index >= 96)
  )
    return { error: 400 };
  return { body };
}

export default async function transfer(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Type", "application/json");
  function reply(status, data = {}) {
    res.statusCode = status;
    res.end(JSON.stringify(data));
  }
  function limited(seconds) {
    res.setHeader("Retry-After", String(seconds));
    return reply(429, { retryAfter: seconds });
  }
  const client = clientKey(req);
  const flood = limiter.take("requests-" + client, 360, 60);
  if (flood) return limited(flood);
  if (req.headers["sec-fetch-site"] === "cross-site") return reply(403);
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return reply(405);
  }
  if (
    String(req.headers["content-type"]).split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    return reply(415);
  if (Number(req.headers["content-length"]) > MAX_REQUEST_BYTES)
    return reply(413);
  try {
    const { body, error } = await parseRequest(req);
    if (error) return reply(error);
    const { id, op, index, count, data, owner } = body;
    const wait =
      op === "revoke"
        ? limiter.take("stop-" + client, 30, 60)
        : limiter.take("parts-" + client, 240, 60);
    if (wait) return limited(wait);
    const limits = getCache({ namespace: "wavescan-limits-v1" });
    let retry = 0;
    if (op === "create")
      retry = await limiter.shared(limits, "create-" + client, 10, 600);
    if (op === "publish")
      retry = await limiter.shared(limits, "publish-" + client, 20, 600);
    if (op === "read" && index === 0)
      retry = await limiter.shared(limits, "open-" + client, 40, 60);
    if (retry) return limited(retry);
    const cache = getCache({ namespace: "wavescan-upload-v1" });
    const meta = await cache.get(id);
    const now = Date.now();
    const digest =
      typeof owner === "string" && /^[a-f0-9]{64}$/.test(owner)
        ? createHash("sha256").update(owner).digest("hex")
        : null;
    if (op === "create") {
      const duration = body.duration ?? 600;
      if (
        ![600, 1800, 3600, 86400].includes(duration) ||
        meta ||
        !digest ||
        !Number.isInteger(count) ||
        count < 1 ||
        count > 96
      )
        return reply(400);
      await cache.set(
        id,
        { digest, count, duration, expires: now + 600000, ready: false },
        { ttl: 600 },
      );
      return reply(200);
    }
    if (!meta) return reply(404);
    if (meta.expires <= now) {
      await cache.delete(id);
      await cache.expireTag(id);
      return reply(404);
    }
    const { expires } = meta;
    const ttl = Math.ceil((expires - now) / 1000);
    const part = Number.isInteger(index) && index >= 0 && index < meta.count;
    const key = part ? id + "-" + index : null;
    if (op === "read") {
      if (!meta.ready || !part) return reply(404);
      const chunk = await cache.get(key);
      if (!chunk || Date.now() >= expires) return reply(404);
      return reply(200, { data: chunk, count: meta.count });
    }
    if (!digest || digest !== meta.digest) return reply(403);
    if (op === "revoke") {
      await cache.delete(id);
      await cache.expireTag(id);
      return reply(200);
    }
    if (meta.ready) {
      if (op === "publish")
        return reply(200, {
          expires,
          remaining: expires - now,
          durable: false,
        });
      return reply(409);
    }
    if (
      op === "write" &&
      part &&
      typeof data === "string" &&
      data.length <= 1400000 &&
      data.length % 4 === 0 &&
      /^[a-zA-Z0-9+/]+={0,2}$/.test(data)
    ) {
      await cache.set(key, data, { ttl, tags: [id] });
      if ((await cache.get(key)) !== data) return reply(503);
      return reply(200);
    }
    if (op === "publish") {
      // The selected lifetime begins after upload. Incomplete uploads have a
      // separate ten-minute limit. Give every part the same final deadline.
      const deadline = Date.now() + (meta.duration ?? 600) * 1000;
      const untilDeadline = () =>
        Math.max(1, Math.ceil((deadline - Date.now()) / 1000));
      let next = 0;
      async function publishParts() {
        while (next < meta.count) {
          const partKey = id + "-" + next++;
          const chunk = await cache.get(partKey);
          if (!chunk) throw Error("Missing part");
          await cache.set(partKey, chunk, { ttl: untilDeadline(), tags: [id] });
        }
      }
      await Promise.all(
        Array.from({ length: Math.min(meta.count, 4) }, publishParts),
      );
      const current = await cache.get(id);
      if (
        !current ||
        current.digest !== digest ||
        current.expires <= Date.now()
      )
        return reply(404);
      if (current.ready)
        return reply(200, {
          expires: current.expires,
          remaining: current.expires - Date.now(),
          durable: false,
        });
      await cache.set(
        id,
        { ...meta, expires: deadline, ready: true },
        { ttl: untilDeadline() },
      );
      if (!(await cache.get(id))?.ready) return reply(503);
      return reply(200, {
        expires: deadline,
        remaining: deadline - Date.now(),
        durable: false,
      });
    }
    return reply(400);
  } catch {
    return reply(503);
  }
}
