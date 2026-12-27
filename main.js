import {
  Cloud,
  Redo2,
  GripVertical,
  Keyboard,
  ZoomIn,
  ZoomOut,
  Share2,
  createIcons,
  ScanLine,
  FolderOpen,
  Pencil,
  Save,
  Download,
  ChevronDown,
  Layers,
  Plus,
  FolderInput,
  Camera,
  ImagePlus,
  ShieldCheck,
  Waves,
  Sun,
  Moon,
  Files,
  X,
  RotateCw,
  Crop,
  Undo2,
  Trash2,
  ArrowLeft,
  ArrowRight,
  Check,
} from "lucide";
import { zipSync } from "fflate";
import { archive, unpack, db } from "./autosave.js";
import * as drive from "./drive.js";
const icons = {
  Cloud,
  Redo2,
  GripVertical,
  Keyboard,
  ZoomIn,
  ZoomOut,
  Share2,
  ScanLine,
  FolderOpen,
  Pencil,
  Save,
  Download,
  ChevronDown,
  Layers,
  Plus,
  FolderInput,
  Camera,
  ImagePlus,
  ShieldCheck,
  Waves,
  Sun,
  Moon,
  Files,
  X,
  RotateCw,
  Crop,
  Undo2,
  Trash2,
  ArrowLeft,
  ArrowRight,
  Check,
};
const $ = (id) => document.getElementById(id),
  icon = (k) => '<i data-lucide="' + k + '"></i>',
  paint = () => createIcons({ icons });
const modal = $("modal"),
  presets = [
    "Original",
    "Enhance",
    "Grayscale",
    "B&W",
    "White paper",
    "Sharpen",
  ];
let project,
  index = 0,
  revision = 0,
  stream,
  timer,
  dirty = false;
const current = () => project.pages[index];
function notify(message) {
  clearTimeout(timer);
  $("toast").textContent = message;
  timer = setTimeout(() => ($("toast").textContent = ""), 3500);
}
function action(parent, label, fn, kind = "", symbol = "") {
  const b = document.createElement("button");
  b.className = kind;
  b.title = label;
  b.setAttribute("aria-label", label);
  if (symbol) b.innerHTML = icon(symbol);
  if (kind !== "icon") b.append(label);
  b.onclick = async () => {
    try {
      await fn();
    } catch (e) {
      console.error(e);
      modal.close();
      notify(e.message);
    }
  };
  parent.append(b);
  return b;
}
function popup(title) {
  modal.replaceChildren();
  const h = document.createElement("div");
  h.className = "row";
  h.textContent = title;
  h.append(Object.assign(document.createElement("div"), { className: "grow" }));
  action(h, "Close", () => modal.close(), "icon", "x");
  modal.append(h);
  modal.showModal();
  paint();
}
modal.onclose = () => {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
};
function theme(t) {
  document.body.className = t;
  $("themes").replaceChildren();
  for (const [key, s] of [
    ["Luminous Blue", "waves"],
    ["light", "sun"],
    ["dark", "moon"],
  ]) {
    const b = action(
      $("themes"),
      key,
      () => {
        theme(key);
        localStorage.theme = key;
      },
      "icon",
      s,
    );
    b.classList.toggle("active", key === t);
  }
  paint();
}
function fresh() {
  return { id: Date.now(), name: "Untitled scan", pages: [] };
}
const selectedPages = new Set();
const past = [],
  future = [];
let checkpoint, pendingSave;
function status(text, failed = false) {
  $("saveStatus").textContent = text;
  $("saveStatus").classList.toggle("failed", failed);
}
function persist() {
  const owner = project;
  dirty = true;
  status("Saving…");
  const record = archive(owner, past, checkpoint, future);
  drive.enqueue(record, refreshDrive);
  const task = db("put", record)
    .then(() => {
      if (owner === project && pendingSave === task) {
        owner.updated = record.updated;
        dirty = false;
        status("Saved locally");
      }
      return true;
    })
    .catch(() => {
      if (owner === project && pendingSave === task) {
        status("Save failed", true);
        notify(
          "Browser storage unavailable or full. Download an editable project to keep your work.",
        );
      }
      return false;
    });
  pendingSave = task;
  return task;
}
function rememberView() {
  checkpoint.index = index;
  checkpoint.selected = project.pages.map((page) => selectedPages.has(page));
  if (
    !project.pages.length &&
    !past.length &&
    !future.length &&
    !project.updated
  )
    return;
  const view = { id: project.id, index, selected: checkpoint.selected };
  try {
    localStorage.setItem("wavescan-last", String(project.id));
    localStorage.setItem("wavescan-view-" + project.id, JSON.stringify(view));
  } catch {}
}
// Image strings and geometry are replaced on edit, so snapshots can share them.
function snapshot() {
  return {
    name: project.name,
    pages: project.pages.map((page) => ({ ...page })),
    index,
    selected: project.pages.map((page) => selectedPages.has(page)),
  };
}
function resetHistory() {
  past.length = future.length = 0;
  checkpoint = snapshot();
}
function restore(from, to) {
  if (!from.length) return;
  to.push(checkpoint);
  checkpoint = from.pop();
  project.name = checkpoint.name;
  project.pages = checkpoint.pages.map((page) => ({ ...page }));
  index = checkpoint.index;
  selectedPages.clear();
  project.pages.forEach((page, i) => {
    if (checkpoint.selected[i]) selectedPages.add(page);
  });
  render();
  persist();
}
$("undo").onclick = () => restore(past, future);
$("redo").onclick = () => restore(future, past);
function load(p, saved) {
  if (dirty && !confirm("Discard unsaved changes?")) return;
  $("home").hidden = true;
  $("saved").replaceChildren();
  $("search").oninput = null;
  $("studio").hidden = false;
  history.replaceState({ scanId: p.id }, "", "#editor");
  project = p;
  selectedPages.clear();
  index = 0;
  dirty = false;
  resetHistory();
  if (saved?.current) {
    past.push(...saved.past);
    future.push(...saved.future);
    checkpoint = saved.current;
    let view = checkpoint;
    try {
      view = JSON.parse(localStorage.getItem("wavescan-view-" + p.id)) || view;
    } catch {}
    index =
      Number.isInteger(view.index) && p.pages[view.index]
        ? view.index
        : checkpoint.index;
    p.pages.forEach((page, i) => {
      if (view.selected?.[i]) selectedPages.add(page);
    });
  }
  status(saved ? "Saved locally" : "Autosave on");
  refreshDrive();
  modal.close();
  render();
  if (!saved && p.pages.length) persist();
  else if (
    saved &&
    drive.job(p.id).link &&
    p.updated !== drive.job(p.id).link.updated
  )
    drive.enqueue(archive(p, past, checkpoint, future), refreshDrive);
}
window.onbeforeunload = (e) => {
  if (dirty || drive.hasPendingUploads()) {
    e.preventDefault();
    e.returnValue = "";
  }
};
function change() {
  past.push(checkpoint);
  if (past.length > 40) past.shift();
  future.length = 0;
  checkpoint = snapshot();
  render();
  persist();
}
$("rename").onclick = () => {
  popup("Rename scan");
  const field = document.createElement("input");
  field.value = project.name;
  field.maxLength = 80;
  modal.append(field);
  const done = action(
    modal,
    "Done",
    () => {
      project.name = field.value.trim() || "Untitled scan";
      modal.close();
      change();
    },
    "primary",
  );
  field.onkeydown = (e) => {
    if (e.key === "Enter") done.click();
  };
  field.select();
};
function canvas(w, h) {
  return Object.assign(document.createElement("canvas"), {
    width: w,
    height: h,
  });
}
async function decode(src) {
  const im = new Image();
  im.src = src;
  await im.decode();
  return im;
}
async function processPage(p, maxSize = Infinity) {
  const im = await decode(p.src);
  const [x, y, w, h] = p.rect || [0, 0, im.width, im.height];
  const scale = Math.min(1, maxSize / Math.max(w, h));
  const width = Math.max(1, Math.round(w * scale)),
    height = Math.max(1, Math.round(h * scale));
  const c = p.turn % 2 ? canvas(height, width) : canvas(width, height),
    ctx = c.getContext("2d");
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((p.turn * Math.PI) / 2);
  ctx.drawImage(im, x, y, w, h, -width / 2, -height / 2, width, height);
  if (p.filter || p.adjustments)
    enhance(ctx, c.width, c.height, p.filter, p.adjustments);
  return c;
}
import { enhance, controls } from "./filters.js";
import { detect, straighten, edgeCurve } from "./scanner.js";
import { reviewSpine, renderLeaf } from "./spread.js";
let bookImport = false;
async function add(source, w, h, expected, book = false) {
  const scale = Math.min(1, 2600 / Math.max(w, h)),
    c = canvas(
      Math.max(1, Math.round(w * scale)),
      Math.max(1, Math.round(h * scale)),
    );
  const ctx = c.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(source, 0, 0, c.width, c.height);
  const shape = { book };
  const edges = detect(c, shape);
  if (
    expected &&
    (!edges ||
      edges.some(
        ([x, y], i) =>
          Math.hypot(
            x / c.width - expected[i][0] / w,
            y / c.height - expected[i][1] / h,
          ) > 0.035,
      ))
  )
    return false;
  const original = c.toDataURL("image/jpeg", 0.95);
  if (book) {
    const leaves = await reviewSpine(c, edges, shape.edgePoints);
    if (!leaves) return null;
    const pages = leaves.map((leaf) => ({
      ...leaf,
      original,
      turn: 0,
      filter: 0,
      src: renderLeaf(c, leaf.corners, leaf.edgePoints, leaf.spine).toDataURL(
        "image/jpeg",
        0.95,
      ),
    }));
    index = project.pages.length;
    project.pages.push(...pages);
    change();
    notify("Two pages added · Adjust corners to refine the split");
    return true;
  }
  project.pages.push({
    src: edges
      ? straighten(c, edges, shape.edgePoints).toDataURL("image/jpeg", 0.95)
      : original,
    edgePoints: shape.edgePoints,
    original: edges ? original : undefined,
    corners: edges,
    turn: 0,
    filter: 0,
  });
  index = project.pages.length - 1;
  change();
  return !!edges;
}
async function ingest(files, book = false) {
  if (!$("home").hidden) load(fresh());
  for (const f of files) {
    const url = URL.createObjectURL(f);
    try {
      const im = await decode(url);
      await add(im, im.width, im.height, undefined, book);
    } catch {
      notify("Could not read " + f.name);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}
$("images").onchange = (e) => {
  ingest([...e.target.files], bookImport);
  e.target.value = "";
};
function pickImages(book = false) {
  bookImport = book;
  $("images").click();
}
$("importBtn").onclick = () => pickImages();
window.ondragover = (e) => e.preventDefault();
window.ondrop = (e) => {
  e.preventDefault();
  if (!modal.open) ingest([...e.dataTransfer.files]);
};
$("plus").onclick = () => {
  popup("Add pages");
  action(modal, "Open camera", camera, "primary", "camera");
  action(modal, "Scan open book", () => camera(true), "outline", "files");
  action(
    modal,
    "Import images",
    () => {
      modal.close();
      pickImages();
    },
    "outline",
    "image-plus",
  );
  action(
    modal,
    "Import open book",
    () => {
      modal.close();
      pickImages(true);
    },
    "outline",
    "files",
  );
  for (const button of modal.querySelectorAll(":scope > button")) {
    const label = button.getAttribute("aria-label");
    button.removeAttribute("title");
    button.classList.add("add-choice");
    if (keys[label]) button.dataset.shortcut = keys[label];
  }
  paint();
};
async function camera(startBook = false) {
  popup("Camera");
  const v = document.createElement("video");
  v.playsInline = true;
  v.muted = true;
  v.autoplay = true;
  const frame = document.createElement("div"),
    hint = document.createElement("p");
  frame.style.cssText =
    "position:relative;width:fit-content;max-width:100%;margin:auto";
  v.style.cssText = "display:block;max-width:100%;width:auto";
  const overlay = canvas(1, 1);
  overlay.style.cssText =
    "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
  frame.append(v, overlay);
  const options = document.createElement("div");
  options.className = "capture-options";
  function option(label, checked) {
    const wrap = document.createElement("label"),
      input = document.createElement("input");
    input.type = "checkbox";
    input.checked = checked;
    wrap.append(input, label);
    options.append(wrap);
    return input;
  }
  const auto = option("Auto capture", true),
    book = option("Book mode", startBook),
    batch = option("Multiple pages", false);
  const instructions = document.createElement("p");
  instructions.hidden = !startBook;
  instructions.textContent =
    "Frame both pages side by side with the spine vertical. Each scan adds two pages.";
  book.onchange = () => {
    instructions.hidden = !book.checked;
    reset();
  };
  const progress = document.createElement("progress");
  progress.max = 1000;
  modal.append(frame, options, instructions, hint, progress);
  let anchor,
    started,
    lastTime = -1,
    lastTick = 0,
    waiting = false,
    absentSince = 0;
  function reset() {
    anchor = null;
    progress.value = 0;
  }
  auto.onchange = batch.onchange = reset;
  let reviewing = false;
  async function capture(automatic = false) {
    if (
      reviewing ||
      waiting ||
      !modal.open ||
      !v.isConnected ||
      v.readyState < 2 ||
      !v.videoWidth
    )
      return;
    if (automatic && !anchor) return;
    reviewing = true;
    let found;
    try {
      found = await add(
        v,
        v.videoWidth,
        v.videoHeight,
        automatic ? anchor : undefined,
        book.checked,
      );
    } finally {
      reviewing = false;
    }
    reset();
    if (found === null) {
      auto.checked = false;
      hint.textContent = "Split cancelled. Capture again when ready.";
      return;
    }
    shoot.disabled = true;
    if (!found && !automatic) {
      modal.close();
      return adjustCorners(current());
    }
    if (!found) {
      hint.textContent = "Page moved. Hold still to try again.";
      return;
    }
    if (!batch.checked) {
      modal.close();
      return;
    }
    waiting = true;
    absentSince = 0;
    hint.textContent = book.checked
      ? "Two pages saved. Move the book out of frame before the next spread."
      : "Page saved. Remove it before adding the next page.";
    done.textContent = "Done (" + project.pages.length + " pages)";
  }
  function track() {
    if (!v.isConnected || !modal.open) return;
    if (reviewing) {
      setTimeout(track, 135);
      return;
    }
    if (document.hidden || v.readyState < 2 || v.paused) {
      reset();
      shoot.disabled = true;
    } else if (v.currentTime !== lastTime) {
      const now = performance.now();
      lastTime = v.currentTime;
      if (now - lastTick > 550) {
        reset();
        absentSince = 0;
      }
      lastTick = now;
      const shape = { book: book.checked };
      const edges = detect(v, shape);
      overlay.width = v.videoWidth;
      overlay.height = v.videoHeight;
      if (edges) {
        const pen = overlay.getContext("2d");
        pen.beginPath();
        edges.forEach(([x, y], i) => {
          pen.lineTo(x, y);
          if (!shape.edgePoints) return;
          const [u, v] = edges[(i + 1) % 4],
            curve = edgeCurve(shape.edgePoints[i]);
          for (let k = 1; k < 48; k++) {
            const t = k / 48,
              d = curve(t);
            pen.lineTo(
              x + (u - x) * t - (v - y) * d,
              y + (v - y) * t + (u - x) * d,
            );
          }
        });
        pen.closePath();
        pen.strokeStyle = "#00edac";
        pen.lineWidth = overlay.width / 115;
        pen.fillStyle = "#00edac22";
        pen.fill();
        pen.stroke();
      }
      shoot.disabled = waiting;
      if (waiting) {
        if (edges) absentSince = 0;
        else if (!absentSince) absentSince = now;
        else if (now - absentSince >= 650) {
          waiting = false;
          absentSince = 0;
          hint.textContent = "Ready for the next page";
        }
      } else if (!edges) {
        reset();
        hint.textContent = book.checked
          ? "Frame both pages and tap Capture page to split the spread."
          : batch.checked
            ? "Ready for the next page · Tap Capture page to set corners manually."
            : "No edges detected. Tap Capture page to set corners manually.";
      } else {
        if (
          !anchor ||
          edges.some(
            ([x, y], i) =>
              Math.hypot(x - anchor[i][0], y - anchor[i][1]) >
              0.015 * Math.min(v.videoWidth, v.videoHeight),
          )
        ) {
          anchor = edges;
          started = now;
        }
        hint.textContent = auto.checked
          ? "Edges detected · Hold steady"
          : "Edges detected · Tap Capture page";
        progress.value = auto.checked ? now - started : 0;
        if (progress.value >= progress.max) capture(true);
      }
    }
    setTimeout(track, 135);
  }
  const shoot = action(modal, "Capture page", capture, "primary", "camera");
  shoot.disabled = true;
  const done = action(modal, "Done", () => modal.close(), "outline");
  paint();
  try {
    const feed = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 3840 },
        height: { ideal: 2160 },
      },
    });
    if (!v.isConnected || !modal.open) {
      feed.getTracks().forEach((t) => t.stop());
      return;
    }
    stream = feed;
    v.srcObject = feed;
    await v.play();
    track();
  } catch {
    if (!v.isConnected || !modal.open) return;
    popup("Camera unavailable");
    modal.append(
      "Allow camera access on HTTPS or localhost, or choose a photo from your device.",
    );
    action(
      modal,
      "Take or choose photo",
      () => {
        modal.close();
        pickImages(book.checked);
      },
      "primary",
    );
  }
}
$("camera").onclick = () => camera();
$("openBook").onclick = () => camera(true);
function bindPageDrag(item, page) {
  const list = item.parentElement,
    button = item.firstElementChild;
  const grip = document.createElement("span");
  grip.className = "page-grip";
  grip.innerHTML = icon("grip-vertical");
  button.append(grip);
  button.querySelector("img").draggable = false;
  button.onpointerdown = (start) => {
    if (
      start.button !== 0 ||
      !start.isPrimary ||
      (start.pointerType !== "mouse" && !grip.contains(start.target))
    )
      return;
    const pages = project.pages,
      active = current();
    const moving = selectedPages.has(page) ? targetPages() : [page];
    const group = new Set(moving);
    const items = [...list.children];
    const horizontal = getComputedStyle(list).flexDirection === "row";
    const badge = document.createElement("div");
    badge.className = "drag-count";
    badge.textContent =
      moving.length === 1 ? "Move page" : "Move " + moving.length + " pages";
    let x = start.clientX,
      y = start.clientY,
      slot,
      frame,
      dragging = false;
    button.setPointerCapture(start.pointerId);
    function position(final = false) {
      const rect = list.getBoundingClientRect();
      const pos = horizontal ? x : y,
        low = horizontal ? rect.left : rect.top,
        high = horizontal ? rect.right : rect.bottom;
      const speed = pos < low + 30 ? -9 : pos > high - 30 ? 9 : 0;
      if (!final) {
        if (horizontal) list.scrollLeft += speed;
        else list.scrollTop += speed;
        badge.style.left =
          Math.max(4, Math.min(innerWidth - badge.offsetWidth - 4, x + 12)) +
          "px";
        badge.style.top = Math.max(4, y - 42) + "px";
      }
      slot = items.findIndex((el) => {
        const r = el.getBoundingClientRect();
        return pos < (horizontal ? r.left + r.width / 2 : r.top + r.height / 2);
      });
      if (slot < 0) slot = items.length;
      if (final) return;
      items.forEach((el, i) => {
        el.classList.toggle("insert-before", i === slot);
        el.classList.toggle(
          "insert-after",
          i === items.length - 1 && slot === items.length,
        );
      });
    }
    function tick() {
      if (!button.isConnected) return finish();
      position();
      frame = requestAnimationFrame(tick);
    }
    button.onpointermove = (e) => {
      x = e.clientX;
      y = e.clientY;
      if (dragging || Math.hypot(x - start.clientX, y - start.clientY) < 6)
        return;
      dragging = true;
      items.forEach((el, i) =>
        el.classList.toggle("moving", group.has(pages[i])),
      );
      document.body.append(badge);
      tick();
    };
    function finish(e) {
      button.onpointermove =
        button.onpointerup =
        button.onlostpointercapture =
          null;
      if (!dragging) return;
      cancelAnimationFrame(frame);
      badge.remove();
      items.forEach((el) =>
        el.classList.remove("moving", "insert-before", "insert-after"),
      );
      if (e?.type !== "pointerup") return;
      const blockClick = (ev) => ev.stopImmediatePropagation();
      button.addEventListener("click", blockClick, true);
      setTimeout(
        () => button.removeEventListener("click", blockClick, true),
        0,
      );
      const r = list.getBoundingClientRect();
      x = e.clientX;
      y = e.clientY;
      if (
        x < r.left - 24 ||
        x > r.right + 24 ||
        y < r.top - 24 ||
        y > r.bottom + 24
      )
        return;
      position(true);
      const keep = (p) => !group.has(p);
      const order = [
        ...pages.slice(0, slot).filter(keep),
        ...moving,
        ...pages.slice(slot).filter(keep),
      ];
      if (order.every((p, i) => p === pages[i])) return;
      project.pages = order;
      index = order.indexOf(moving.includes(active) ? active : page);
      change();
    }
    button.onpointerup = button.onlostpointercapture = finish;
  };
}
async function render() {
  $("undo").disabled = !past.length;
  $("redo").disabled = !future.length;
  rememberView();
  clearZoom();
  const token = ++revision,
    list = $("pages"),
    pages = project.pages,
    p = current(),
    tools = $("toolbar"),
    filters = $("filters");
  $("name").textContent = project.name;
  $("count").textContent = pages.length;
  $("empty").hidden = !!p;
  $("editor").hidden = !p;
  list.replaceChildren();
  tools.replaceChildren();
  filters.replaceChildren();
  $("preview").replaceChildren();
  if (!p) {
    action(list, "Add a page", () => $("plus").click(), "blank", "files");
    paint();
    return;
  }
  pages.forEach((page, i) => {
    const item = document.createElement("div");
    item.className = "page-item";
    list.append(item);
    const b = action(
      item,
      "Page " + (i + 1),
      () => {
        index = i;
        render();
      },
      i === index ? "active" : "",
    );
    b.innerHTML = '<img alt=""><small>' + (i + 1) + "</small>";
    b.firstChild.src = page.thumb || page.src;
    const check = document.createElement("input");
    check.type = "checkbox";
    check.title = "Select page " + (i + 1);
    check.setAttribute("aria-label", check.title);
    check.checked = selectedPages.has(page);
    check.onchange = () => {
      if (check.checked) selectedPages.add(page);
      else selectedPages.delete(page);
      check.blur();
      rememberView();
      updateScope();
    };
    item.append(check);
    if (pages.length > 1) bindPageDrag(item, page);
    if (i === index)
      requestAnimationFrame(() => {
        if (b.isConnected) {
          list.scrollTop =
            item.offsetTop -
            list.offsetTop -
            list.clientHeight / 2 +
            b.clientHeight / 2;
          list.scrollLeft =
            item.offsetLeft -
            list.offsetLeft -
            list.clientWidth / 2 +
            b.clientWidth / 2;
        }
      });
  });
  function tool(label, s, fn) {
    return action(tools, label, fn, "icon", s);
  }
  function move(n) {
    pages.splice(index, 1);
    index += n;
    pages.splice(index, 0, p);
    change();
  }
  tool("Scan next page", "camera", () => camera(Boolean(p.spine)));
  tool("Move earlier", "arrow-left", () => move(-1)).disabled = index === 0;
  tool("Move later", "arrow-right", () => move(1)).disabled =
    index === pages.length - 1;
  tool("Rotate", "rotate-cw", () => {
    if (selectedPages.size)
      return applyBatch((page) => ({ turn: (page.turn + 1) % 4 }));
    p.turn = (p.turn + 1) % 4;
    change();
  }).dataset.batch = "Rotate";
  const cropBtn = tool("Crop", "crop", () => crop(p, c));
  const adjust = action(
    tools,
    "Adjust corners",
    () => adjustCorners(p),
    "outline",
    "scan-line",
  );
  adjust.disabled = true;
  cropBtn.disabled = true;
  tool("Reset page", "undo-2", () => {
    p.turn = p.filter = 0;
    delete p.adjustments;
    if (p.original) {
      p.src = p.original;
      delete p.original;
      delete p.corners;
      delete p.bends;
      delete p.edgePoints;
      delete p.spine;
    }
    delete p.rect;
    change();
  });
  tool("Delete page", "trash-2", () => {
    if (selectedPages.size) {
      if (
        !confirm(
          "Delete selected pages (" +
            selectionNumbers() +
            ")? You can undo this change.",
        )
      )
        return;
      const remaining = pages.filter((page) => !selectedPages.has(page));
      const next =
        pages.slice(index).find((page) => !selectedPages.has(page)) ??
        remaining.at(-1);
      selectedPages.clear();
      project.pages = remaining;
      index = Math.max(0, remaining.indexOf(next));
      change();
      return;
    }
    if (confirm("Delete this page?")) {
      pages.splice(index, 1);
      index = Math.max(0, Math.min(index, pages.length - 1));
      change();
    }
  }).dataset.batch = "Delete page";
  presets.forEach((s, i) =>
    action(
      filters,
      s,
      () => {
        if (selectedPages.size) return applyBatch({ filter: i });
        p.filter = i;
        change();
      },
      p.filter === i ? "active" : "",
    ),
  );
  paint();
  const c = await processPage(p);
  if (token !== revision) return;
  $("preview").append(c);
  enableZoom(c);
  updateScope();
  cropBtn.disabled = false;
  adjust.disabled = false;
  thumbnail(p, c);
  checkpoint.pages[index].thumb = p.thumb;
  list.children[index].querySelector("img").src = p.thumb;
}
function thumbnail(p, c) {
  const thumb = canvas(
    150,
    Math.min(900, Math.max(1, (150 * c.height) / c.width)),
  );
  thumb.getContext("2d").drawImage(c, 0, 0, thumb.width, thumb.height);
  p.thumb = thumb.toDataURL("image/jpeg");
}
async function adjustCorners(p) {
  clearZoom();
  const token = ++revision,
    original = p.original || p.src;
  const im = await decode(original);
  if (token !== revision) return;
  const w = im.width,
    h = im.height;
  const source = canvas(w, h);
  source.getContext("2d").drawImage(im, 0, 0);
  function valid(q) {
    return (
      Array.isArray(q) &&
      q.length === 4 &&
      q.every(
        (point) =>
          Array.isArray(point) &&
          point.length === 2 &&
          point.every(Number.isFinite) &&
          point[0] >= 0 &&
          point[0] <= w &&
          point[1] >= 0 &&
          point[1] <= h,
      ) &&
      q.every(([x, y], i) => {
        const [u, v] = q[(i + 1) % 4],
          [a, b] = q[(i + 2) % 4];
        return (
          (u - x) * (b - y) - (v - y) * (a - x) > w * h * 0.002 &&
          Math.hypot(u - x, v - y) > 5
        );
      })
    );
  }
  const detected = valid(p.corners) ? p.corners : detect(source);
  const points = (
    detected || [
      [0, 0],
      [w, 0],
      [w, h],
      [0, h],
    ]
  ).map((point) => [...point]);
  const tools = $("toolbar"),
    area = $("preview"),
    hint = $("filters");
  tools.replaceChildren();
  action(tools, "Cancel", render);
  const bends = points.map((_, i) =>
    Number.isFinite(p.bends?.[i])
      ? Math.max(-0.22, Math.min(0.22, p.bends[i]))
      : 0,
  );
  const edges = bends.map((k, i) => {
    const saved = p.edgePoints?.[i];
    if (
      Array.isArray(saved) &&
      saved.every(
        (pt, j) =>
          Array.isArray(pt) &&
          pt.length === 2 &&
          pt.every(Number.isFinite) &&
          pt[0] > (j ? saved[j - 1][0] : 0) &&
          pt[0] < 1 &&
          Math.abs(pt[1]) <= 1,
      )
    )
      return saved.map((pt) => [...pt]);
    return [[0.5, k]];
  });
  let curved = Boolean(p.edgePoints) || bends.some(Boolean),
    selected = null;
  const toggle = action(tools, "Bend edges", () => {
    curved = !curved;
    selected = null;
    draw();
  });
  const remove = action(
    tools,
    "Remove point",
    () => {
      if (!selected) return;
      const list = edges.find((e) => e.includes(selected));
      list.splice(list.indexOf(selected), 1);
      selected = null;
      rebuild();
    },
    "outline",
    "trash-2",
  );
  function coords(i, t, k) {
    const [x, y] = points[i],
      [u, v] = points[(i + 1) % 4];
    return [x + t * (u - x) - k * (v - y), y + t * (v - y) + k * (u - x)];
  }
  function position(i) {
    if (i < 4) return points[i];
    const { side, knot } = handles[i];
    return coords(side, ...knot);
  }
  function project(i, x, y) {
    const [a, b] = points[i],
      [u, v] = points[(i + 1) % 4],
      dx = u - a,
      dy = v - b,
      len = Math.max(1, dx * dx + dy * dy);
    return [
      ((x - a) * dx + (y - b) * dy) / len,
      ((y - b) * dx - (x - a) * dy) / len,
    ];
  }
  const apply = action(
    tools,
    "Apply corners",
    () => {
      if (!valid(points)) return;
      const result = renderLeaf(
        source,
        points,
        curved ? edges : undefined,
        p.spine,
      ).toDataURL("image/jpeg", 0.95);
      delete p.bends;
      p.edgePoints = curved ? edges : undefined;
      p.original = original;
      p.corners = points;
      p.src = result;
      delete p.rect;
      change();
    },
    "primary",
    "check",
  );
  paint();
  const frame = document.createElement("div");
  frame.className = "corner-frame";
  frame.style.setProperty("--ratio", w / h);
  im.draggable = false;
  frame.append(im);
  const mask = document.createElement("div");
  mask.className = "corner-mask";
  mask.append(im.cloneNode());
  frame.append(mask);
  const outline = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  outline.setAttribute("viewBox", "0 0 " + w + " " + h);
  const polygon = document.createElementNS(outline.namespaceURI, "polygon");
  polygon.setAttribute("vector-effect", "non-scaling-stroke");
  outline.append(polygon);
  frame.append(outline);
  area.replaceChildren(frame);
  const lens = canvas(256, 256);
  lens.className = "loupe";
  lens.hidden = true;
  tools.append(lens);
  function magnify(i) {
    const [x, y] = position(i),
      rect = frame.getBoundingClientRect();
    const size = (112 * w) / rect.width / 3;
    const ctx = lens.getContext("2d");
    ctx.fillStyle = "#283145";
    ctx.fillRect(0, 0, 256, 256);
    ctx.drawImage(
      source,
      x - size / 2,
      y - size / 2,
      size,
      size,
      0,
      0,
      256,
      256,
    );
    ctx.beginPath();
    for (const sign of [-1, 1]) {
      ctx.moveTo(128 + sign * 7, 128);
      ctx.lineTo(128 + sign * 42, 128);
      ctx.moveTo(128, 128 + sign * 7);
      ctx.lineTo(128, 128 + sign * 42);
    }
    ctx.lineWidth = 7;
    ctx.strokeStyle = "#102447";
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#46ffdb";
    ctx.stroke();
    const px = rect.left + (x / w) * rect.width,
      py = rect.top + (y / h) * rect.height;
    lens.style.left = Math.max(8, Math.min(innerWidth - 120, px - 56)) + "px";
    lens.style.top = (py > 185 ? py - 170 : py + 58) + "px";
    lens.hidden = false;
  }
  const sides = ["Top", "Right", "Bottom", "Left"];
  let handles = [];
  function rebuild() {
    handles.forEach((h) => h.remove());
    handles = [];
    ["Top left", "Top right", "Bottom right", "Bottom left"].forEach((name) =>
      make(name + " corner"),
    );
    edges.forEach((list, side) =>
      list.forEach((knot, j) =>
        make(
          sides[side] + " edge" + (list.length > 1 ? " " + (j + 1) : ""),
          side,
          knot,
        ),
      ),
    );
    draw();
  }
  frame.onclick = (e) => {
    if (!curved || e.target.closest("button")) return;
    const rect = frame.getBoundingClientRect(),
      x = ((e.clientX - rect.left) * w) / rect.width,
      y = ((e.clientY - rect.top) * h) / rect.height;
    let best = Infinity,
      side,
      knot;
    edges.forEach((list, i) => {
      const [t] = project(i, x, y);
      if (t < 0.01 || t > 0.99 || list.some((pt) => Math.abs(pt[0] - t) < 0.01))
        return;
      const k = edgeCurve(list)(t),
        [u, v] = coords(i, t, k),
        d = Math.hypot(x - u, y - v);
      if (d < best) {
        best = d;
        side = i;
        knot = [t, k];
      }
    });
    if ((best * rect.width) / w > 26) return;
    selected = knot;
    edges[side].push(knot);
    edges[side].sort((a, b) => a[0] - b[0]);
    rebuild();
  };
  function make(name, side, knot) {
    const i = handles.length,
      handle = document.createElement("button");
    handles.push(handle);
    handle.side = side;
    handle.knot = knot;
    handle.setAttribute("aria-label", name);
    if (knot) handle.className = "bend";
    frame.append(handle);
    function move(x, y) {
      if (i < 4)
        points[i] = [Math.max(0, Math.min(w, x)), Math.max(0, Math.min(h, y))];
      else {
        const list = edges[side],
          j = list.indexOf(knot),
          [t, k] = project(side, x, y);
        knot[0] = Math.max(
          (list[j - 1]?.[0] ?? 0) + 0.005,
          Math.min((list[j + 1]?.[0] ?? 1) - 0.005, t),
        );
        knot[1] = Math.max(-1, Math.min(1, k));
      }
      draw();
      magnify(i);
    }
    handle.onpointerdown = (e) => {
      selected = knot;
      draw();
      handle.setPointerCapture(e.pointerId);
      magnify(i);
    };
    handle.onlostpointercapture =
      handle.onkeyup =
      handle.onblur =
        () => (lens.hidden = true);
    handle.onpointermove = (e) => {
      if (!handle.hasPointerCapture(e.pointerId)) return;
      const rect = frame.getBoundingClientRect();
      move(
        ((e.clientX - rect.left) * w) / rect.width,
        ((e.clientY - rect.top) * h) / rect.height,
      );
    };
    handle.onkeydown = (e) => {
      selected = knot;
      if (knot && e.key === "Delete") {
        draw();
        remove.click();
        return;
      }
      const step = e.shiftKey ? 10 : 1;
      const delta = {
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
      }[e.key];
      if (delta) {
        e.preventDefault();
        const [x, y] = position(i);
        move(x + delta[0], y + delta[1]);
      }
    };
  }
  function draw() {
    toggle.classList.toggle("active", curved);
    toggle.setAttribute("aria-pressed", String(curved));
    remove.hidden = !curved;
    remove.disabled = !selected;
    const boundary = curved
      ? edges.flatMap((list, i) => {
          const curve = edgeCurve(list);
          return [[0, 0], ...list].flatMap(([t], j) => {
            const span = (list[j]?.[0] ?? 1) - t;
            const count = Math.max(8, Math.ceil(100 * span));
            return Array.from({ length: count }, (_, k) => {
              const u = t + (k * span) / count;
              return coords(i, u, curve(u));
            });
          });
        })
      : points;
    apply.disabled =
      !valid(points) ||
      boundary.some(
        ([x, y]) => x < -0.01 || y < -0.01 || x > w + 0.01 || y > h + 0.01,
      );
    polygon.setAttribute(
      "points",
      boundary.map((point) => point.join(",")).join(" "),
    );
    polygon.setAttribute("stroke", apply.disabled ? "#ff574e" : "#00edac");
    hint.textContent = apply.disabled
      ? "Keep edges inside the photo and corners in order."
      : curved
        ? "Tap an edge to add a point. Drag orange points to shape it."
        : "Drag each handle to a corner of the paper.";
    handles.forEach((handle, i) => {
      handle.hidden = i >= 4 && !curved;
      handle.classList.toggle(
        "selected",
        !!selected && handle.knot === selected,
      );
      const [x, y] = position(i);
      const left = (x / w) * 100 + "%",
        top = (y / h) * 100 + "%";
      Object.assign(handles[i].style, { left, top });
    });
    const path = boundary.map(
      ([x, y]) => (x / w) * 100 + "% " + (y / h) * 100 + "%",
    );
    mask.style.clipPath = "polygon(" + path.join(",") + ")";
  }
  rebuild();
}
function crop(p, c) {
  clearZoom();
  const tools = $("toolbar");
  tools.replaceChildren();
  $("filters").replaceChildren();
  $("filters").textContent = "Drag a rectangle to crop";
  action(tools, "Cancel", render);
  let start, box;
  const apply = action(
    tools,
    "Apply crop",
    () => {
      let [x, y, w, h] = box,
        W = c.width,
        H = c.height;
      for (let i = 0; i < p.turn; i++) {
        [x, y, w, h] = [y, W - x - w, h, w];
        [W, H] = [H, W];
      }
      p.rect = [x + (p.rect?.[0] || 0), y + (p.rect?.[1] || 0), w, h];
      change();
    },
    "primary",
  );
  apply.disabled = true;
  const ctx = c.getContext("2d"),
    original = ctx.getImageData(0, 0, c.width, c.height);
  function point(e) {
    const r = c.getBoundingClientRect();
    return ["x", "y"].map((k, i) =>
      Math.round(
        Math.min(
          1,
          Math.max(
            0,
            (e[i ? "clientY" : "clientX"] - r[k]) / r[i ? "height" : "width"],
          ),
        ) * c[i ? "height" : "width"],
      ),
    );
  }
  c.onpointerdown = (e) => {
    start = point(e);
    c.setPointerCapture(e.pointerId);
  };
  c.onpointermove = (e) => {
    if (!start) return;
    const [a, b] = start,
      [u, v] = point(e);
    box = [Math.min(a, u), Math.min(b, v), Math.abs(a - u), Math.abs(b - v)];
    apply.disabled = box[2] < 10 || box[3] < 10;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.putImageData(original, 0, 0);
    ctx.fillStyle = "#06163199";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.putImageData(original, 0, 0, ...box);
  };
  c.onpointerup = c.onpointercancel = () => (start = null);
}
function download(blob, name) {
  const a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(blob);
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
function filename() {
  return project.name.replace(/[^\p{L}\p{N}_ -]/gu, "_") || "document";
}
$("save").onclick = () => {
  popup("Save project");
  action(
    modal,
    "Google Drive autosave",
    () => drivePanel(true),
    "outline",
    "cloud",
  );
  paint();
  action(
    modal,
    "Save in this browser",
    async () => {
      if (!(await persist())) return;
      modal.close();
      notify("Saved in My scans");
    },
    "primary",
  );
  const include = document.createElement("input");
  include.type = "checkbox";
  const option = document.createElement("label");
  option.className = "backup-history";
  option.append(include, "Include edit history and deleted pages in download");
  modal.append(option);
  action(
    modal,
    "Download editable project",
    () => {
      const backup = include.checked
        ? archive(project, past, checkpoint, future)
        : project;
      download(
        new Blob([JSON.stringify(backup)], {
          type: "application/octet-stream",
        }),
        filename() + ".wavescan",
      );
      modal.close();
    },
    "outline",
  );
  const note = document.createElement("p");
  note.textContent =
    "My scans keeps up to 40 undo and redo steps in this browser. Download a backup before clearing site data.";
  modal.append(note);
};
$("library").onclick = showHome;
$("newScan").onclick = () => load(fresh());
$("importProject").onclick = () => $("file").click();
$("receive").onclick = () => sharing();
$("homeArt").append(document.querySelector(".art").cloneNode(true));
async function showHome() {
  if (dirty) await pendingSave;
  if (dirty && !confirm("Return home and discard unsaved changes?")) return;
  dirty = false;
  project = fresh();
  selectedPages.clear();
  resetHistory();
  revision++;
  $("studio").hidden = true;
  $("home").hidden = false;
  if (!location.hash.startsWith("#receive="))
    history.replaceState(null, "", location.pathname);
  const list = $("saved");
  list.textContent = "Loading projects…";
  $("search").value = "";
  try {
    const saved = (await db("getAll")).sort(
      (a, b) => (b.updated || b.id) - (a.updated || a.id),
    );
    if ($("home").hidden) return;
    try {
      const last = localStorage.getItem("wavescan-last");
      const position = saved.findIndex((p) => String(p.id) === last);
      if (position > 0) saved.unshift(...saved.splice(position, 1));
    } catch {}
    function display() {
      list.replaceChildren();
      for (const record of saved.filter((p) =>
        p.name.toLowerCase().includes($("search").value.trim().toLowerCase()),
      )) {
        const p = record.timeline ? record.timeline[record.cursor] : record;
        const row = document.createElement("div");
        row.className = "saved-item";
        const open = action(
          row,
          p.name,
          () => {
            const savedScan = unpack(record);
            load(savedScan.project, savedScan);
          },
          "saved-open",
        );
        open.replaceChildren();
        if (p.pages.length) {
          const img = document.createElement("img");
          img.alt = "";
          const cover = p.pages[0].thumb ?? p.pages[0].src;
          img.src = record.timeline ? record.images[cover] : cover;
          open.append(img);
        } else open.innerHTML = icon("files");
        const title = document.createElement("span");
        title.textContent = p.name;
        const details = document.createElement("p");
        details.textContent =
          p.pages.length +
          (p.pages.length === 1 ? " page" : " pages") +
          " · " +
          new Date(record.updated || record.id).toLocaleString(undefined, {
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
          });
        if (record === saved[0]) details.prepend("Resume · ");
        title.append(details);
        open.append(title);
        action(
          row,
          "Delete saved scan",
          async () => {
            if (confirm("Delete " + p.name + " from this browser?")) {
              await db("delete", record.id);
              drive.unlink(record.id);
              try {
                localStorage.removeItem("wavescan-view-" + record.id);
              } catch {}
              saved.splice(saved.indexOf(record), 1);
              display();
            }
          },
          "icon",
          "trash-2",
        );
        list.append(row);
      }
      if (!list.children.length) {
        const empty = document.createElement("div");
        empty.className = "empty-shelf";
        empty.innerHTML =
          icon("folder-open") +
          (saved.length
            ? "<h3>No matching projects</h3><p>Try another project name.</p>"
            : "<h3>No saved projects yet</h3><p>Your scans will appear here automatically as you edit.</p>");
        list.append(empty);
      }
      paint();
    }
    $("search").oninput = display;
    display();
  } catch {
    list.textContent =
      "Browser storage unavailable. You can still import and download project files.";
  }
}
$("open").onclick = () => $("file").click();
$("file").onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  try {
    await openRecord(JSON.parse(await f.text()));
  } catch {
    modal.close();
    notify("Choose a valid .wavescan project file");
  }
};
async function openRecord(record, file) {
  if (
    record.timeline &&
    (!Array.isArray(record.timeline) ||
      !record.timeline.length ||
      record.timeline.length > 41 ||
      !Number.isInteger(record.cursor) ||
      !Array.isArray(record.images))
  )
    throw Error();
  const saved = unpack(record);
  const p = saved.project;
  const states = saved.current
    ? [...saved.past, saved.current, ...saved.future]
    : [p];
  const dimensions = new Map();
  async function measure(src) {
    if (!dimensions.has(src)) {
      const { width, height } = await decode(src);
      dimensions.set(src, { width, height });
    }
    return dimensions.get(src);
  }
  for (const state of states) {
    if (typeof state.name !== "string" || !Array.isArray(state.pages))
      throw Error();
    if (
      saved.current &&
      (!Number.isInteger(state.index) ||
        state.index < 0 ||
        state.index >= Math.max(1, state.pages.length) ||
        !Array.isArray(state.selected) ||
        state.selected.length !== state.pages.length ||
        !state.selected.every((x) => typeof x === "boolean"))
    )
      throw Error();
    for (const page of state.pages) {
      if (
        typeof page.src !== "string" ||
        !/^data:image\/jpeg;base64,/.test(page.src) ||
        ![0, 1, 2, 3].includes(page.turn) ||
        !Number.isInteger(page.filter) ||
        !presets[page.filter]
      )
        throw Error();
      if (
        !saved.current ||
        typeof page.thumb !== "string" ||
        !page.thumb.startsWith("data:image/jpeg;base64,")
      )
        delete page.thumb;
      if (page.original !== undefined) {
        if (
          typeof page.original !== "string" ||
          !page.original.startsWith("data:image/jpeg;base64,")
        )
          throw Error();
        await measure(page.original);
      }
      const im = await measure(page.src),
        r = page.rect;
      if (
        r &&
        (!Array.isArray(r) ||
          r.length !== 4 ||
          !r.every((n) => Number.isInteger(n) && n >= 0) ||
          !r[2] ||
          !r[3] ||
          r[0] + r[2] > im.width ||
          r[1] + r[3] > im.height)
      )
        throw Error();
    }
    for (const page of state.pages) {
      if (page.adjustments !== undefined) {
        if (
          !page.adjustments ||
          typeof page.adjustments !== "object" ||
          Array.isArray(page.adjustments)
        )
          throw Error();
        for (const key of controls) {
          const value = page.adjustments[key] ?? 0;
          if (
            !Number.isInteger(value) ||
            value > 100 ||
            value < (["Brightness", "Contrast"].includes(key) ? -100 : 0)
          )
            throw Error();
        }
      }
      if (
        !page.thumb &&
        (page.rect || page.turn || page.filter || page.adjustments)
      )
        thumbnail(page, await processPage(page, 540));
    }
  }
  if (saved.current) p.pages = saved.current.pages.map((page) => ({ ...page }));
  p.id = Date.now();
  load(p, saved.current ? saved : undefined);
  if (saved.current && project === p) {
    await persist();
    if (file) drive.attach(p.id, file, p.updated);
    refreshDrive();
  }
}
function driveText(state) {
  if (!state.link) return "Off";
  if (state.error) return "Sync paused";
  if (!drive.connected()) return "Reconnect Drive";
  return state.next || state.busy ? "Syncing…" : "Drive synced";
}
function refreshDrive() {
  const state = drive.job(project.id);
  const b = $("driveStatus");
  b.hidden = !state.link;
  b.textContent = driveText(state);
  b.classList.toggle("failed", !!state.error);
  const info = $("driveInfo");
  if (info && info.dataset.id === String(project.id)) {
    info.textContent = state.error || driveText(state);
  }
}
function syncNow() {
  const record = archive(project, past, checkpoint, future);
  record.updated = project.updated;
  drive.enqueue(record, refreshDrive, true);
}
window.addEventListener("online", () => {
  if (drive.job(project.id).next && drive.connected()) syncNow();
});
$("driveStatus").onclick = () => drivePanel(true);
$("driveLibrary").onclick = () => drivePanel(false);
async function drivePanel(editing) {
  popup("Google Drive");
  const note = (text) => {
    const p = document.createElement("p");
    p.textContent = text;
    modal.append(p);
    return p;
  };
  const info = note("");
  info.setAttribute("role", "status");
  const active = () => modal.open && info.isConnected;
  const state = drive.job(project.id);
  if (editing) {
    info.id = "driveInfo";
    info.dataset.id = project.id;
    note(
      "Autosave includes original scans and up to 40 history steps, including deleted pages. Wait for “Drive synced” before switching devices.",
    );
    if (state.link)
      action(
        modal,
        "Stop Drive autosave",
        () => {
          drive.unlink(project.id);
          refreshDrive();
          modal.close();
          notify("Autosave stopped. Your Drive backup was kept.");
        },
        "outline",
      );
  } else {
    note(
      "Open a backup to continue editing. Sign in with the same Google account on each device. Backups are in WaveScan’s private Drive folder.",
    );
  }
  if (!drive.configured) {
    info.textContent =
      "Google Drive is not configured for this site yet. Local autosave is available.";
    action(
      modal,
      editing ? "Save options" : "Back to My scans",
      () => (editing ? $("save").click() : modal.close()),
      "primary",
    );
    return;
  }
  if (!drive.connected()) {
    info.textContent = "Preparing Google sign-in…";
    try {
      await drive.prepare();
    } catch (e) {
      info.textContent = e.message;
      return;
    }
    if (!active()) return;
    info.textContent =
      state.link && editing
        ? "Reconnect to resume autosave."
        : "Only WaveScan’s own Drive data is requested.";
    const connect = action(
      modal,
      "Connect Google Drive",
      async () => {
        connect.disabled = true;
        try {
          await drive.connect();
          if (!active()) return;
          if (editing && state.link && state.next) syncNow();
          refreshDrive();
          drivePanel(editing);
        } catch (e) {
          info.textContent = e.message;
          connect.disabled = false;
        }
      },
      "primary",
    );
    return;
  }
  if (editing) {
    refreshDrive();
    if (state.link) {
      action(modal, "Sync now", syncNow, "primary");
    } else {
      const enable = action(
        modal,
        "Enable Drive autosave",
        async () => {
          enable.disabled = true;
          const owner = project;
          const currentVersion = checkpoint;
          info.textContent = "Creating backup…";
          try {
            if (!owner.updated) await persist();
            if (!active() || project !== owner) return;
            const file = await drive.write(
              archive(owner, past, checkpoint, future),
            );
            drive.attach(owner.id, file, owner.updated);
            if (project === owner && currentVersion !== checkpoint) syncNow();
            refreshDrive();
            if (active()) drivePanel(true);
          } catch (e) {
            info.textContent = e.message;
            enable.disabled = false;
          }
        },
        "primary",
      );
    }
  } else {
    info.textContent = "Loading backups…";
    try {
      const files = await drive.list();
      if (!active()) return;
      info.textContent = files.length
        ? "Choose a project to open with Drive autosave on."
        : "No backups yet. In a project, choose Save and then Google Drive autosave.";
      for (const file of files) {
        const label =
          file.name.replace(/\.wavescan$/, "") +
          " · " +
          new Date(file.modifiedTime).toLocaleString();
        const open = action(
          modal,
          label,
          async () => {
            open.disabled = true;
            info.textContent = "Opening backup…";
            try {
              const record = await drive.read(file);
              if (!active()) return;
              if (!record.timeline) throw Error("Invalid WaveScan backup.");
              await openRecord(record, file);
            } catch (e) {
              info.textContent = e.message;
              open.disabled = false;
            }
          },
          "outline drive-file",
        );
      }
    } catch (e) {
      info.textContent = e.message;
    }
  }
  action(modal, "Disconnect this session", () => {
    drive.disconnect();
    refreshDrive();
    modal.close();
  });
}
function targetPages() {
  return project.pages.filter(
    (page) => !selectedPages.size || selectedPages.has(page),
  );
}
function selectionNumbers() {
  return project.pages
    .flatMap((page, i) => (selectedPages.has(page) ? [i + 1] : []))
    .join(", ");
}
async function pdf(pages, quality) {
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  for (const page of pages) {
    const c = await processPage(page);
    const img = await doc.embedJpg(c.toDataURL("image/jpeg", quality));
    c.width = 0;
    const scale = 842 / Math.max(img.width, img.height),
      width = img.width * scale,
      height = img.height * scale;
    doc.addPage([width, height]).drawImage(img, { x: 0, y: 0, width, height });
  }
  return doc.save();
}
$("exportBtn").onclick = () => {
  if (!current()) {
    notify("Add a page before exporting");
    return;
  }
  const pages = targetPages(),
    scoped = selectedPages.size > 0;
  const names = pages.map(
    (page) => "document-" + (project.pages.indexOf(page) + 1) + ".pdf",
  );
  popup(scoped ? "Export selected pages" : "Export pages");
  if (scoped)
    modal.append(
      Object.assign(document.createElement("p"), {
        textContent: "Selected pages · " + selectionNumbers(),
      }),
    );
  const quality = document.createElement("select");
  quality.setAttribute("aria-label", "Image quality");
  quality.add(new Option("High quality", "0.92"));
  quality.add(new Option("Compact · smaller file", "0.62"));
  modal.append(quality);
  function option(label, type) {
    action(
      modal,
      label,
      async () => {
        const q = Number(quality.value),
          base = filename() + (scoped ? "-selected" : ""),
          selected = index;
        const status = document.createElement("p");
        popup("Export");
        modal.append(status);
        status.textContent = "Preparing PDF…";
        let blob, name;
        if (type === "zip" || type === "files") {
          const files = {};
          for (let i = 0; i < pages.length; i++) {
            if (!modal.open || !status.isConnected) return;
            status.textContent =
              "Preparing page " + (i + 1) + " of " + pages.length;
            files[names[i]] = await pdf([pages[i]], q);
          }
          if (!modal.open || !status.isConnected) return;
          if (type === "files") {
            const downloads = Object.entries(files).map(([name, data]) => [
              new Blob([data], { type: "application/pdf" }),
              name,
            ]);
            status.textContent =
              "Download each PDF below. If your browser blocks multiple downloads, use the individual buttons.";
            if (downloads.length > 1)
              action(
                modal,
                "Download all PDFs",
                () => {
                  for (const [file, label] of downloads) download(file, label);
                },
                "primary",
              );
            for (const [file, label] of downloads)
              action(
                modal,
                "Download " + label,
                () => download(file, label),
                "outline",
              );
            return;
          }
          blob = new Blob([zipSync(files)], { type: "application/zip" });
          name = base + ".zip";
        } else {
          blob = new Blob(
            [await pdf(type === "one" ? [pages[selected]] : pages, q)],
            { type: "application/pdf" },
          );
          name =
            type === "one"
              ? "document-" + (selected + 1) + ".pdf"
              : base + ".pdf";
        }
        if (!status.isConnected || !modal.open) return;
        status.textContent =
          "Ready · " + (blob.size / 1048576).toFixed(2) + " MB";
        action(
          modal,
          "Download " + name,
          () => {
            download(blob, name);
            modal.close();
          },
          "primary",
        );
      },
      type === "all" ? "primary" : "outline",
    );
  }
  option(scoped ? "Selected pages in one PDF" : "All pages in one PDF", "all");
  if (!scoped) option("Page " + (index + 1) + " only · PDF", "one");
  option("Individual PDF files", "files");
  option("Separate PDFs · ZIP", "zip");
};
function updateScope() {
  checkpoint.selected = project.pages.map((page) => selectedPages.has(page));
  if ($("zoom").hidden) return;
  const bar = $("scope"),
    n = selectedPages.size;
  bar.hidden = false;
  bar.replaceChildren();
  bar.append(n ? n + " selected" : "Page " + (index + 1));
  for (const button of $("toolbar").querySelectorAll("[data-batch]")) {
    button.title = n
      ? button.dataset.batch === "Rotate"
        ? "Rotate selected pages"
        : "Delete selected pages"
      : button.dataset.batch;
    button.setAttribute("aria-label", button.title);
  }
  if (project.pages.length > 1) {
    if (n < project.pages.length)
      action(bar, "Select all", () => {
        project.pages.forEach((p) => selectedPages.add(p));
        render();
      });
    if (n)
      action(bar, "Clear selection", () => {
        selectedPages.clear();
        render();
      });
    $("zoom").lastElementChild.hidden = !!n;
  }
  action(bar, "Compare", comparePage);
  const targets = n ? [...selectedPages] : [current()];
  Array.from($("filters").children).forEach((button, i) => {
    button.classList.toggle(
      "active",
      targets.every((p) => p.filter === i),
    );
  });
}
async function comparePage() {
  const token = revision;
  const before = await processPage({
    ...current(),
    filter: 0,
    adjustments: undefined,
  });
  if (token !== revision || $("zoom").hidden) return;
  const after = canvas(before.width, before.height);
  after.getContext("2d").drawImage($("preview").querySelector("canvas"), 0, 0);
  popup("Compare · Page " + (index + 1));
  const view = document.createElement("div");
  view.className = "comparison";
  view.style.setProperty("--ratio", before.width / before.height);
  const slider = document.createElement("input");
  slider.type = "range";
  slider.value = 50;
  slider.setAttribute("aria-label", "Before and after");
  slider.oninput = () => {
    view.style.setProperty("--split", slider.value + "%");
    slider.setAttribute(
      "aria-valuetext",
      slider.value + "% before, " + (100 - slider.value) + "% after",
    );
  };
  slider.oninput();
  view.append(after, before);
  const labels = document.createElement("div");
  labels.className = "compare-labels";
  labels.append(
    "Before",
    Object.assign(document.createElement("span"), { textContent: "After" }),
  );
  modal.append(labels, view, slider);
  modal.addEventListener(
    "close",
    () => {
      before.width = after.width = 0;
      labels.remove();
      view.remove();
      slider.remove();
    },
    { once: true },
  );
  slider.focus();
}
async function applyBatch(settings) {
  const owner = project;
  const targets = targetPages();
  const pending = targets.map((page) => ({
    ...page,
    ...(typeof settings === "function" ? settings(page) : settings),
  }));
  popup("Updating pages");
  const status = document.createElement("p");
  modal.append(status);
  for (const [i, page] of pending.entries()) {
    status.textContent =
      "Updating page " + (i + 1) + " of " + pending.length + "…";
    const preview = await processPage(page, 540);
    if (!modal.open || !status.isConnected || owner !== project) return;
    thumbnail(page, preview);
    preview.width = 0;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  if (!modal.open || !status.isConnected || owner !== project) return;
  pending.forEach((page, i) => Object.assign(targets[i], page));
  if (selectedPages.size && !selectedPages.has(current()))
    index = owner.pages.indexOf(targets[0]);
  modal.close();
  change();
  notify(
    "Updated " + pending.length + (pending.length === 1 ? " page" : " pages"),
  );
}
async function adjustTones() {
  const n = selectedPages.size;
  const page =
      n && !selectedPages.has(current())
        ? project.pages.find((p) => selectedPages.has(p))
        : current(),
    token = revision;
  const raw = await processPage(
    { ...page, filter: 0, adjustments: undefined },
    1100,
  );
  if (token !== revision) return;
  popup("Adjust image");
  const body = document.createElement("div");
  body.className = "tones";
  const preview = canvas(raw.width, raw.height),
    ctx = preview.getContext("2d");
  const panel = document.createElement("div");
  const photo = document.createElement("div");
  photo.className = "tone-photo";
  photo.append(preview);
  body.append(photo, panel);
  modal.append(body);
  const summary = document.createElement("p");
  summary.textContent =
    "Page " + (project.pages.indexOf(page) + 1) + " · " + presets[page.filter];
  panel.append(summary);
  let frame;
  const settings = {};
  function paintPreview() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (!modal.open || !body.isConnected) return;
      ctx.drawImage(raw, 0, 0);
      enhance(ctx, raw.width, raw.height, page.filter, settings);
    });
  }
  for (const key of controls) {
    const label = document.createElement("label"),
      range = document.createElement("input"),
      out = document.createElement("output");
    range.type = "range";
    range.min = ["Brightness", "Contrast"].includes(key) ? -100 : 0;
    range.max = 100;
    range.value = page.adjustments?.[key] ?? 0;
    range.setAttribute("aria-label", key);
    range.oninput = () => {
      settings[key] = Number(range.value);
      out.value = range.value;
      paintPreview();
    };
    label.append(key, out, range);
    panel.append(label);
    range.oninput();
  }
  action(
    panel,
    "Reset sliders",
    () =>
      panel.querySelectorAll("input").forEach((i) => {
        i.value = 0;
        i.oninput();
      }),
    "outline",
  );
  if (project.pages.length > 1) {
    const note = document.createElement("p");
    note.textContent = n
      ? "Only selected pages will receive these slider values. Each keeps its filter."
      : "Applying these sliders to all pages replaces their slider values and keeps their filters.";
    note.style.fontSize = "13px";
    modal.append(note);
  }
  const actions = document.createElement("div");
  actions.className = "tone-actions";
  modal.append(actions);
  const values = () =>
    Object.values(settings).some(Boolean) ? { ...settings } : undefined;
  action(actions, "Cancel", () => modal.close());
  if (n) {
    action(
      actions,
      "Apply to selected (" + n + ")",
      () => applyBatch({ adjustments: values() }),
      "primary",
    );
    return;
  }
  if (project.pages.length > 1)
    action(
      actions,
      "Apply to all pages",
      () => applyBatch({ adjustments: values() }),
      "outline",
    );
  action(
    actions,
    "Apply to this page",
    () => {
      page.adjustments = values();
      modal.close();
      change();
    },
    "primary",
  );
}
let zoomObserver;
function clearZoom() {
  $("scope").hidden = true;
  $("scope").replaceChildren();
  zoomObserver?.disconnect();
  $("zoom").hidden = true;
  $("zoom").replaceChildren();
  $("preview").classList.remove("reading");
  const c = $("preview").querySelector("canvas");
  if (c) {
    c.style.width = "";
    c.style.height = "";
    c.onpointerdown = c.onpointermove = c.ondblclick = null;
  }
}
function enableZoom(c) {
  const area = $("preview"),
    bar = $("zoom");
  area.classList.add("reading");
  bar.hidden = false;
  let level = 1;
  const minus = action(
    bar,
    "Zoom out",
    () => set(level / 1.25),
    "icon",
    "zoom-out",
  );
  const fit = action(bar, "Fit page", () => set(1));
  const plus = action(
    bar,
    "Zoom in",
    () => set(level * 1.25),
    "icon",
    "zoom-in",
  );
  const page = current();
  action(bar, "Adjust", adjustTones, page.adjustments ? "active" : "");
  if (project.pages.length > 1)
    action(bar, "Apply filter to all", () => {
      popup("Apply filter to all pages?");
      const note = document.createElement("p");
      note.textContent =
        "Use " +
        presets[page.filter] +
        " on all " +
        project.pages.length +
        " pages. Each page keeps its manual adjustments.";
      modal.append(note);
      action(
        modal,
        "Apply to all pages",
        () => applyBatch({ filter: page.filter }),
        "primary",
      );
      action(modal, "Cancel", () => modal.close(), "outline");
    });
  function set(value) {
    const x = (area.scrollLeft + area.clientWidth / 2) / area.scrollWidth,
      y = (area.scrollTop + area.clientHeight / 2) / area.scrollHeight;
    level = Math.min(8, Math.max(0.5, value));
    const scale =
      level *
      Math.min(
        (area.clientWidth - 36) / c.width,
        (area.clientHeight - 36) / c.height,
      );
    c.style.width = c.width * scale + "px";
    c.style.height = c.height * scale + "px";
    fit.textContent = level === 1 ? "Fit page" : Math.round(100 * level) + "%";
    minus.disabled = level <= 0.5;
    plus.disabled = level >= 8;
    area.scrollLeft = x * area.scrollWidth - area.clientWidth / 2;
    area.scrollTop = y * area.scrollHeight - area.clientHeight / 2;
  }
  let drag;
  c.onpointerdown = (e) => {
    c.setPointerCapture(e.pointerId);
    drag = [e.clientX + area.scrollLeft, e.clientY + area.scrollTop];
  };
  c.onpointermove = (e) => {
    if (drag && c.hasPointerCapture(e.pointerId)) {
      area.scrollLeft = drag[0] - e.clientX;
      area.scrollTop = drag[1] - e.clientY;
    }
  };
  c.ondblclick = () => set(level === 1 ? 2 : 1);
  zoomObserver = new ResizeObserver(() => set(level));
  zoomObserver.observe(area);
  set(1);
  paint();
}
theme("Luminous Blue");
try {
  if (localStorage.theme) theme(localStorage.theme);
} catch {}
project = fresh();
async function resume(id) {
  const token = revision;
  try {
    const record = await db("get", id);
    if (revision !== token) return;
    if (!record) return showHome();
    const saved = unpack(record);
    load(saved.project, saved);
  } catch {
    showHome();
    notify("Could not restore this project. Check browser storage.");
  }
}
if (location.hash === "#editor" && history.state?.scanId)
  resume(history.state.scanId);
else if (location.hash === "#editor") load(project);
else showHome();

async function sharing(code) {
  const subset = { name: project.name, pages: targetPages() };
  const selection = selectionNumbers();
  const { share } = await import("./share.js");
  share({
    modal,
    popup,
    action,
    project: subset,
    selection,
    processPage,
    decode,
    load,
    code,
  });
}
$("share").onclick = () => sharing();
function openLink() {
  if (location.hash.startsWith("#receive=")) {
    const code = location.hash.slice(9);
    history.replaceState(null, "", location.pathname);
    sharing(code);
  }
}
window.addEventListener("hashchange", openLink);
openLink();

const keys = {
  Undo: "Ctrl+Z",
  Redo: "Ctrl+Shift+Z",
  "Rotate selected pages": "R",
  "Delete selected pages": "Delete",
  Compare: "V",
  "Select all": "L",
  "Clear selection": "Q",
  Adjust: "T",
  "Apply filter to all": "F",
  "Keyboard shortcuts": "?",
  "My scans": "H",
  "New project": "N",
  "Import .wavescan": "O",
  "Open project": "O",
  "Open shared scan": "S",
  "Share or receive": "S",
  Save: "Ctrl+S",
  Export: "E",
  "Rename project": "F2",
  "Add pages": "A",
  "Add a page": "A",
  "Open camera": "C",
  "Scan next page": "C",
  "Scan open book": "B",
  "Import images": "I",
  "Import open book": "P",
  "Move earlier": "[",
  "Move later": "]",
  Rotate: "R",
  Crop: "X",
  "Adjust corners": "D",
  "Reset page": "U",
  "Delete page": "Delete",
  "Zoom out": "-",
  "Zoom in": "+",
  "Fit page": "0",
  "Apply corners": "Enter",
  "Apply crop": "Enter",
  Cancel: "Escape",
  "Bend edges": "B",
  "Remove point": "Delete",
  "Capture page": "Space",
  "Split pages": "Enter",
  ...Object.fromEntries(presets.map((name, i) => [name, String(i + 1)])),
};
$("rename").title = "Rename project";
for (const button of document.querySelectorAll("button"))
  if (!button.title) button.title = button.textContent.trim();
const labelOf = (b) =>
  b.title ||
  b.dataset.hint ||
  b.getAttribute("aria-label") ||
  b.textContent.trim();
const tip = document.createElement("div");
tip.id = "tip";
tip.hidden = true;
document.body.append(tip);
function hideTip() {
  tip.hidden = true;
}
document.addEventListener("pointerover", (e) => {
  const button = e.target.closest("button");
  if (!button || e.pointerType === "touch") return;
  if (button.classList.contains("add-choice")) return hideTip();
  const name = labelOf(button),
    key = keys[name];
  if (button.title) {
    button.dataset.hint = button.title;
    button.removeAttribute("title");
    button.addEventListener(
      "pointerleave",
      () => {
        if (!button.title) button.title = button.dataset.hint;
        delete button.dataset.hint;
      },
      { once: true },
    );
  }
  (button.closest("dialog") || document.body).append(tip);
  tip.textContent = name + (key ? "  ·  " + key : "");
  tip.hidden = false;
  const rect = button.getBoundingClientRect();
  tip.style.left =
    Math.max(
      5,
      Math.min(
        innerWidth - tip.offsetWidth - 5,
        rect.left + (rect.width - tip.offsetWidth) / 2,
      ),
    ) + "px";
  tip.style.top =
    (rect.top > 52 ? rect.top - tip.offsetHeight - 6 : rect.bottom + 6) + "px";
});
for (const event of ["pointerout", "pointerdown", "keydown", "scroll"])
  document.addEventListener(event, hideTip, true);
$("help").onclick = () => {
  popup("Keyboard shortcuts");
  for (const [label, key] of Object.entries({
    ...keys,
    "Previous / next page": "← / →",
    "Nudge a corner": "Arrow keys",
    "Nudge 10 pixels": "Shift + arrows",
  })) {
    const row = document.createElement("div");
    row.className = "keyrow";
    row.textContent = label;
    const k = document.createElement("kbd");
    k.textContent = key;
    row.append(k);
    modal.append(row);
  }
};
window.addEventListener("keydown", (e) => {
  if (
    e.defaultPrevented ||
    e.target.matches("textarea,input,select,[contenteditable]") ||
    e.altKey ||
    e.repeat
  )
    return;
  const dialog =
    document.querySelector(".spine-review[open]") ||
    document.querySelector("dialog[open]");
  if (dialog && e.key === "Escape") return;
  if (
    !dialog &&
    $("home").hidden &&
    (e.ctrlKey || e.metaKey) &&
    ["z", "y"].includes(e.key.toLowerCase())
  ) {
    e.preventDefault();
    $(e.shiftKey || e.key.toLowerCase() === "y" ? "redo" : "undo").click();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() !== "s") return;
  if (
    !dialog &&
    $("home").hidden &&
    current() &&
    !$("zoom").hidden &&
    ["ArrowLeft", "ArrowRight"].includes(e.key)
  ) {
    e.preventDefault();
    index = Math.max(
      0,
      Math.min(
        project.pages.length - 1,
        index + (e.key === "ArrowLeft" ? -1 : 1),
      ),
    );
    render();
    return;
  }
  if (e.key === "Enter" && e.target.closest("button")) return;
  const key =
    e.ctrlKey || e.metaKey
      ? "Ctrl+S"
      : e.key === " "
        ? "Space"
        : e.key === "="
          ? "+"
          : e.key.length === 1
            ? e.key.toUpperCase()
            : e.key;
  const button = [...(dialog || document).querySelectorAll("button")].find(
    (b) => b.getClientRects().length && !b.disabled && keys[labelOf(b)] === key,
  );
  if (button) {
    e.preventDefault();
    button.click();
  }
});
