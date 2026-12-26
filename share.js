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
  async function request(op, params) {
    const response = await fetch("/api/transfer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op, ...params }),
      signal,
    });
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
    const pages = [];
    for (const page of project.pages) {
      const canvas = await processPage(page);
      if (signal.aborted) return;
      pages.push(canvas.toDataURL("image/jpeg", 0.95));
      canvas.width = 0;
    }
    const secret = Array.from(
      crypto.getRandomValues(new Uint8Array(20)),
      (x) => alphabet[x % 32],
    ).join("");
    const owner = Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) =>
      x.toString(16).padStart(2, "0"),
    ).join("");
    const { id, key } = await credentials(secret);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = encoder.encode(JSON.stringify({ name: project.name, pages }));
    if (data.length + 28 > 96 * chunkSize)
      throw Error("This copy exceeds 96 MB. Share fewer pages at a time.");
    const bytes = new Uint8Array(data.length + 28);
    bytes.set(iv);
    bytes.set(
      new Uint8Array(
        await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data),
      ),
      12,
    );
    const count = Math.ceil(bytes.length / chunkSize);
    status.textContent =
      "Uploading encrypted copy… Keep this window open until the link appears.";
    await request("create", { id, owner, count });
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
            bytes.subarray(index * chunkSize, (index + 1) * chunkSize),
          ),
        });
        status.textContent = "Uploaded " + ++done + " of " + count + " parts…";
      }
    }
    await Promise.all([upload(), upload(), upload()]);
    const { expires, remaining } = await request("publish", { id, owner });
    if (signal.aborted) return;
    status.textContent =
      "Ready. You can close WaveScan or lock your phone. Anyone with this link or code can open a copy until " +
      new Date(expires).toLocaleTimeString() +
      ".";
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
        } catch {
          status.textContent =
            "Could not confirm removal. Try again or wait for expiry.";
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
    const chunks = [];
    let count = 1;
    for (let index = 0; index < count; index++) {
      const part = await request("read", { id, index });
      count = part.count;
      chunks.push(Uint8Array.from(atob(part.data), (x) => x.charCodeAt(0)));
      status.textContent =
        "Downloaded " + (index + 1) + " of " + count + " parts…";
    }
    const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: bytes.slice(0, 12) },
      key,
      bytes.subarray(12),
    );
    const data = JSON.parse(new TextDecoder().decode(plain));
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
      await decode(src);
      pages.push({ src, turn: 0, filter: 0 });
    }
    if (!signal.aborted) {
      load({ name: data.name, pages, id: Date.now() });
      if (modal.open) modal.close();
    }
  }
  popup("Share or receive");
  if (project.pages.length) {
    note(
      "Upload an encrypted copy of the project name and visible pages for 10 minutes. Anyone with the link can save it. Original photos and edit history stay here.",
    );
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
