import { getCache } from "@vercel/functions";
import { createHash } from "node:crypto";

export default async function transfer(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Type", "application/json");
  function reply(status, data = {}) {
    res.statusCode = status;
    res.end(JSON.stringify(data));
  }
  if (
    req.method !== "POST" ||
    !req.headers["content-type"]?.startsWith("application/json")
  )
    return reply(405);
  try {
    let body = req.body;
    if (!body) {
      let raw = "";
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 1450000) return reply(413);
      }
      body = JSON.parse(raw);
    }
    const { id, op, index, count, data, owner } = body;
    if (!/^wavescan-[a-f0-9]{64}$/.test(id)) return reply(400);
    const cache = getCache({ namespace: "wavescan-upload-v1" });
    const meta = await cache.get(id);
    const now = Date.now();
    const digest =
      typeof owner === "string" && /^[a-f0-9]{64}$/.test(owner)
        ? createHash("sha256").update(owner).digest("hex")
        : null;
    if (op === "create") {
      if (
        meta ||
        !digest ||
        !Number.isInteger(count) ||
        count < 1 ||
        count > 96
      )
        return reply(400);
      await cache.set(
        id,
        { digest, count, expires: now + 600000, ready: false },
        { ttl: 600 },
      );
      return reply(200);
    }
    if (!meta || meta.expires <= now) return reply(404);
    const { expires } = meta;
    const ttl = Math.ceil((expires - now) / 1000);
    const part = Number.isInteger(index) && index >= 0 && index < meta.count;
    const key = id + "-" + index;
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
    if (meta.ready) return reply(409);
    if (
      op === "write" &&
      part &&
      typeof data === "string" &&
      data.length <= 1400000 &&
      /^[a-zA-Z0-9+/]+=*$/.test(data)
    ) {
      await cache.set(key, data, { ttl, tags: [id] });
      if ((await cache.get(key)) !== data) return reply(503);
      return reply(200);
    }
    if (op === "publish") {
      await cache.set(id, { ...meta, ready: true }, { ttl });
      if (!(await cache.get(id))?.ready) return reply(503);
      return reply(200, { expires, remaining: expires - Date.now() });
    }
    return reply(400);
  } catch {
    return reply(503);
  }
}
