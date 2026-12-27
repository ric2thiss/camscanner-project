import { createServer } from "vite";

export function configuredUrl(value) {
  if (!value?.trim()) return;
  const url = URL.parse(value.trim());
  if (
    !url ||
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw new Error(
      "SCAN_URL must be an absolute HTTP or HTTPS URL without credentials.",
    );
  return url.href;
}

// Tests that import source modules or inject build-time settings need their own server.
export async function withTestSite(run, { localOnly = false, define } = {}) {
  const target = !localOnly && configuredUrl(process.env.SCAN_URL);
  if (target) return run(target);

  const server = await createServer({
    define,
    logLevel: "error",
    server: { strictPort: false, open: false, hmr: false },
  });
  try {
    await server.listen();
    const url = server.resolvedUrls?.local[0];
    if (!url)
      throw new Error(
        "Vite did not provide a local address for the browser tests.",
      );
    return await run(url);
  } finally {
    await server.close();
  }
}
