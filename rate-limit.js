import process from "node:process";
import { createHash } from "node:crypto";
import { isIP } from "node:net";

export function clientKey(req) {
  // Trust the platform header only on Vercel. Never accept client-provided
  // forwarding headers on the standalone development server.
  const value =
    process.env.VERCEL === "1"
      ? req.headers["x-vercel-forwarded-for"] || req.headers["x-forwarded-for"]
      : req.socket?.remoteAddress;
  const ip = String(value || "")
    .split(",")[0]
    .trim();
  const address =
    isIP(ip) === 6
      ? new URL("http://[" + ip + "]").hostname
      : isIP(ip)
        ? ip
        : "unknown";
  return createHash("sha256").update(address).digest("hex");
}

export function makeLimiter() {
  const buckets = new Map();
  const queues = new Map();

  function take(key, limit, seconds, now = Date.now()) {
    let bucket = buckets.get(key);
    if (!bucket || bucket.until <= now) {
      if (buckets.size >= 8192) buckets.delete(buckets.keys().next().value);
      bucket = { count: 0, until: now + seconds * 1000 };
      buckets.set(key, bucket);
    }
    return ++bucket.count > limit ? Math.ceil((bucket.until - now) / 1000) : 0;
  }

  // Serialize increments per client on this instance. Runtime Cache shares
  // recent counts across warm instances, but does not offer atomic increments.
  async function shared(cache, key, limit, seconds) {
    const local = take(key, limit, seconds);
    if (local) return local;
    const previous = queues.get(key) ?? Promise.resolve();
    const task = previous
      .catch(() => {})
      .then(async () => {
        const stored = await cache.get(key);
        const now = Date.now();
        const bucket =
          stored?.until > now
            ? stored
            : { count: 0, until: now + seconds * 1000 };
        const ttl = Math.ceil((bucket.until - now) / 1000);
        if (bucket.count >= limit) return ttl;
        await cache.set(
          key,
          { count: bucket.count + 1, until: bucket.until },
          { ttl },
        );
        return 0;
      });
    queues.set(key, task);
    try {
      return await task;
    } finally {
      if (queues.get(key) === task) queues.delete(key);
    }
  }
  return { take, shared };
}
