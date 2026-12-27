import { validateScan, readPart } from "./scan-validation.js";
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const encoder = new TextEncoder();
async function credentials(code) {
  const secret = await crypto.subtle.digest("SHA-256", encoder.encode(code));
  const key = await crypto.subtle.importKey("raw", secret, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", secret));
  return {
    key,
    id:
      "wavescan-" +
      Array.from(hash, (x) => x.toString(16).padStart(2, "0")).join(""),
  };
}

const chunkSize = 1024 * 1024;
function base64(bytes) {
  let str = "";
  for (let i = 0; i < bytes.length; i += 8192)
    str += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(str);
}
export function share(options) {
  const { modal, popup, action, project, processPage, decode, load, code } =
    options;
  const controller = new AbortController();
  const { signal } = controller;
  modal.addEventListener("close", () => controller.abort(), { once: true });
  function note(text) {
    const p = document.createElement("p");
    p.textContent = text;
    modal.append(p);
    return p;
  }
  async function request(op, params, attempt = 0) {
    const response = await fetch("/api/transfer", {
      method: "POST",
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op, ...params }),
      signal,
    });
    if (
      !response.ok &&
      (response.status === 404 || response.status >= 500) &&
      attempt < 3 &&
      ["write", "read", "publish"].includes(op)
    ) {
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
      return request(op, params, attempt + 1);
    }
    if (response.status === 429) {
      const seconds = Number(response.headers.get("Retry-After")) || 60;
      throw Error(
        "Sharing limit reached on this network. Try again in " +
          seconds +
          " seconds.",
      );
    }
    if (!response.ok)
      throw Error(
        response.status === 404
          ? "This code is incorrect, expired or no longer available."
          : "Temporary storage is unavailable. Please try again.",
      );
    return response.json();
  }
  function fail(e) {
    if (signal.aborted) return;
    popup("Transfer unavailable");
    note(e.message);
    action(
      modal,
      "Back to Share",
      () => share({ ...options, code: null }),
      "outline",
    );
  }
  async function send() {
    popup("Share project");
    const status = note("Preparing visible pages…");
    const parts = [
      new Blob(['{"name":', JSON.stringify(project.name), ',"pages":[']),
    ];
    let size = parts[0].size + 2 + 28;
    for (const [index, page] of project.pages.entries()) {
      if (signal.aborted) return;
      status.textContent =
        "Preparing page " + (index + 1) + " of " + project.pages.length + "…";
      const canvas = await processPage(page);
      try {
        if (signal.aborted) return;
        const image = canvas.toDataURL("image/jpeg", 0.95);
        if (!image.startsWith("data:image/jpeg;"))
          throw Error("Could not prepare this page.");
        size += image.length + (index ? 3 : 2);
        if (size > 96 * chunkSize)
          throw Error("This copy exceeds 96 MB. Share fewer pages at a time.");
        parts.push(new Blob([index ? ',"' : '"', image, '"']));
      } finally {
        canvas.width = 0;
      }
    }
    parts.push("]}");
    const secret = Array.from(
      crypto.getRandomValues(new Uint8Array(20)),
      (x) => alphabet[x % 32],
    ).join("");
    const owner = Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) =>
      x.toString(16).padStart(2, "0"),
    ).join("");
    const { id, key } = await credentials(secret);
    async function prepareUpload() {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const payload = new Blob(parts);
      parts.length = 0;
      if (signal.aborted) return;
      const encrypted = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        key,
        await payload.arrayBuffer(),
      );
      return new Blob([iv, encrypted]);
    }
    const bytes = await prepareUpload();
    if (signal.aborted) return;
    const count = Math.ceil(bytes.size / chunkSize);
    status.textContent =
      "Uploading encrypted copy… Keep this window open until the link appears.";
    await request("create", {
      id,
      owner,
      count,
      duration: Number(duration.value),
    });
    let next = 0,
      done = 0;
    async function upload() {
      while (next < count) {
        const index = next++;
        await request("write", {
          id,
          owner,
          index,
          data: base64(
            new Uint8Array(
              await bytes
                .slice(index * chunkSize, (index + 1) * chunkSize)
                .arrayBuffer(),
            ),
          ),
        });
        status.textContent = "Uploaded " + ++done + " of " + count + " parts…";
      }
    }
    await Promise.all([upload(), upload(), upload()]);
    const { expires, remaining, durable } = await request("publish", {
      id,
      owner,
    });
    if (signal.aborted) return;
    status.textContent =
      "Ready. You can close WaveScan or lock your phone. Anyone with this link or code can open a copy until " +
      new Date(expires).toLocaleString() +
      "." +
      (durable
        ? ""
        : " Temporary cache space is limited. Save a copy promptly in case the link becomes unavailable early.");
    const pretty = secret.match(/.{4}/g).join("-");
    note(pretty).className = "transfer-code";
    const link = location.origin + location.pathname + "#receive=" + secret;
    const field = document.createElement("input");
    field.className = "outline transfer-field";
    field.readOnly = true;
    field.value = link;
    field.setAttribute("aria-label", "Share link");
    field.onclick = () => field.select();
    modal.append(field);
    const email = document.createElement("a");
    email.className = "outline email";
    email.title = "Open an email draft";
    email.textContent = "Share via email";
    const message = [
      "Open my WaveScan project",
      link,
      "",
      "Or enter this code in WaveScan",
      pretty,
      "",
      "This link expires " +
        new Date(expires).toUTCString() +
        ". Anyone with the link can download a copy.",
    ].join("\r\n");
    email.href =
      "mailto:?subject=" +
      encodeURIComponent(
        "WaveScan · " + project.name.replace(/[\r\n]/g, " ").slice(0, 200),
      ) +
      "&body=" +
      encodeURIComponent(message);
    modal.append(email);
    for (const [label, value] of [
      ["Copy link", link],
      ["Copy code", pretty],
    ]) {
      const btn = action(
        modal,
        label,
        async () => {
          try {
            await navigator.clipboard.writeText(value);
            btn.textContent = "Copied";
          } catch {
            field.value = value;
            field.select();
          }
        },
        "outline",
      );
    }
    if (navigator.share)
      action(
        modal,
        "Share link",
        async () => {
          try {
            await navigator.share({ url: link });
          } catch {}
        },
        "outline",
      );
    action(modal, "Done", () => modal.close(), "primary");
    action(
      modal,
      "Stop sharing",
      async () => {
        try {
          await request("revoke", { id, owner });
          popup("Sharing stopped");
          note("This link and code no longer work.");
        } catch (error) {
          status.textContent = "Could not confirm removal. " + error.message;
        }
      },
      "outline",
    );
    const timer = setTimeout(() => {
      if (field.isConnected && !signal.aborted) {
        popup("Link expired");
        note("Create a new link to share again.");
      }
    }, remaining);
    signal.addEventListener("abort", () => clearTimeout(timer));
  }
  async function receive(value) {
    const secret = value
      .trim()
      .split(/#receive=/i)
      .pop()
      .toUpperCase()
      .replace(/[\s-]/g, "");
    if (
      secret.length !== 20 ||
      [...secret].some((x) => !alphabet.includes(x))
    ) {
      error.textContent =
        "Enter all 20 letters and numbers from the share code.";
      return;
    }
    popup("Opening shared project");
    const status = note("Downloading encrypted pages…");
    const { id, key } = await credentials(secret);
    async function downloadProject() {
      let buffer,
        length = 0;
      let count = 1;
      for (let index = 0; index < count; index++) {
        const part = await request("read", { id, index });
        const chunk = readPart(part, index, count);
        if (!buffer)
          buffer = new Uint8Array(
            part.count === 1 ? chunk.length : part.count * chunkSize,
          );
        buffer.set(chunk, length);
        length += chunk.length;
        count = part.count;
        status.textContent =
          "Downloaded " + (index + 1) + " of " + count + " parts…";
      }
      const bytes = buffer.subarray(0, length);
      const plain = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: bytes.slice(0, 12) },
        key,
        bytes.subarray(12),
      );
      return JSON.parse(new TextDecoder().decode(plain));
    }
    const data = await downloadProject();
    if (
      typeof data.name !== "string" ||
      !Array.isArray(data.pages) ||
      !data.pages.length
    )
      throw Error("Invalid shared project.");
    const pages = [];
    for (const src of data.pages) {
      if (typeof src !== "string" || !src.startsWith("data:image/jpeg;base64,"))
        throw Error("Invalid page.");
      if (signal.aborted) return;
      validateScan(src);
      await decode(src);
      pages.push({ src, turn: 0, filter: 0 });
    }
    if (!signal.aborted) {
      load({ name: data.name, pages, id: Date.now() });
      if (modal.open) modal.close();
    }
  }
  popup("Share or receive");
  const duration = document.createElement("select");
  if (project.pages.length) {
    if (options.selection)
      note("Sharing only selected pages · " + options.selection);
    note(
      "Anyone with the link can save the visible pages. The encrypted copy expires automatically and may be removed earlier if the cache fills up.",
    );
    duration.className = "outline";
    duration.setAttribute("aria-label", "Link lifetime");
    for (const [label, seconds] of [
      ["10 minutes", 600],
      ["30 minutes", 1800],
      ["1 hour", 3600],
      ["24 hours", 86400],
    ])
      duration.add(new Option("Expires in " + label, seconds));
    modal.append(duration);
    action(modal, "Create share link", () => send().catch(fail), "primary");
  }
  note("Paste a link or enter a code from another device.");
  const input = document.createElement("input");
  input.placeholder = "XXXX-XXXX-XXXX-XXXX-XXXX";
  input.className = "outline transfer-field";
  input.setAttribute("aria-label", "Share code");
  modal.append(input);
  const error = note("");
  const open = action(
    modal,
    "Open shared project",
    () => receive(input.value).catch(fail),
    "outline",
  );
  input.onkeydown = (e) => {
    if (e.key === "Enter") open.click();
  };
  if (code) {
    input.value = code;
    open.click();
  }
}
