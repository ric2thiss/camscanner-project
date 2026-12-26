import { Peer } from "peerjs";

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
export function share({
  modal,
  popup,
  action,
  project,
  processPage,
  decode,
  load,
  code,
}) {
  let peer,
    timer,
    ended = false;
  popup("Share or receive");
  const note = (text) => {
    const el = document.createElement("p");
    el.textContent = text;
    modal.append(el);
    return el;
  };
  function stop() {
    ended = true;
    clearTimeout(timer);
    peer?.destroy();
  }
  modal.addEventListener("close", stop, { once: true });
  function fail(message) {
    if (ended) return;
    stop();
    popup("Transfer unavailable");
    note(message);
    note("Try the same Wi-Fi network or transfer a downloaded .wavescan file.");
  }
  function start(sending) {
    timer = setTimeout(
      () =>
        fail(
          sending
            ? "Sharing expired. Create a new link."
            : "Connection timed out. Keep the sender’s Share window open.",
        ),
      sending ? 600000 : 90000,
    );
    peer = sending ? new Peer(sending) : new Peer();
    peer.on("error", (e) =>
      fail(
        e.type === "peer-unavailable"
          ? "Code unavailable. Check the code and ask the sender to keep Share open."
          : "Could not connect to the other device.",
      ),
    );
  }
  async function send() {
    popup("Share project");
    const status = note("Preparing pages…");
    const pages = [];
    for (const page of project.pages) {
      if (ended) return;
      const canvas = await processPage(page);
      pages.push(canvas.toDataURL("image/jpeg", 0.95));
      canvas.width = 0;
    }
    const secret = Array.from(
      crypto.getRandomValues(new Uint8Array(20)),
      (x) => alphabet[x % 32],
    ).join("");
    const { key, id } = await credentials(secret);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = encoder.encode(JSON.stringify({ name: project.name, pages }));
    const encrypted = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      data,
    );
    if (ended) return;
    status.textContent = "Connecting…";
    start(id);
    peer.on("open", () => {
      if (ended) return;
      status.textContent =
        "Keep this window open. Anyone with the code or link can receive a copy for 10 minutes.";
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
      action(modal, "Stop sharing", () => modal.close(), "primary");
    });
    peer.on("connection", (conn) => {
      conn.on("open", () => {
        if (!ended) conn.send({ iv: iv.buffer, encrypted });
      });
      conn.on("data", (msg) => {
        if (msg === "received")
          status.textContent =
            "Copy received. Stop sharing when you’re finished, or keep this window open for another device.";
      });
    });
  }
  async function receive(value) {
    const secret = value.toUpperCase().replace(/[\s-]/g, "");
    if (
      secret.length !== 20 ||
      [...secret].some((x) => !alphabet.includes(x))
    ) {
      error.textContent =
        "Enter all 20 letters and numbers from the share code.";
      return;
    }
    popup("Opening shared project");
    const status = note("Connecting to the sender…");
    const { key, id } = await credentials(secret);
    if (ended) return;
    start();
    peer.on("open", () => {
      const conn = peer.connect(id, { reliable: true });
      conn.on("open", () => (status.textContent = "Receiving pages…"));
      conn.once("data", async (payload) => {
        try {
          const bytes = await crypto.subtle.decrypt(
            { name: "AES-GCM", iv: payload.iv },
            key,
            payload.encrypted,
          );
          const data = JSON.parse(new TextDecoder().decode(bytes));
          if (
            typeof data.name !== "string" ||
            !Array.isArray(data.pages) ||
            !data.pages.length
          )
            throw Error();
          const pages = [];
          for (const src of data.pages) {
            if (
              typeof src !== "string" ||
              !src.startsWith("data:image/jpeg;base64,")
            )
              throw Error();
            await decode(src);
            pages.push({ src, turn: 0, filter: 0 });
          }
          if (ended) return;
          conn.send("received");
          load({ name: data.name, pages, id: Date.now() });
          if (modal.open) modal.close();
        } catch {
          fail("Could not open this transfer. Ask for a fresh code.");
        }
      });
    });
  }
  if (project.pages.length) {
    note(
      "Share the project name and visible pages. Hidden crops and edit history stay here. Keep this tab open for the transfer.",
    );
    action(modal, "Create share link", send, "primary");
  }
  note("Enter a code from another device.");
  const input = document.createElement("input");
  input.placeholder = "XXXX-XXXX-XXXX-XXXX-XXXX";
  input.className = "outline transfer-field";
  input.setAttribute("aria-label", "Share code");
  modal.append(input);
  const error = note("");
  const open = action(
    modal,
    "Open shared project",
    () => receive(input.value),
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
