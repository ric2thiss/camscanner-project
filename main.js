import {
  LayoutGrid,
  FileText,
  Signature,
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
import { canvas, decode, processPage, thumbnail, presets } from "./imaging.js";
import { readProject } from "./project-import.js";
import { bindPageDrag } from "./page-order.js";
import { openExport } from "./export.js";
import { enhance, controls } from "./filters.js";
import { detect, straighten } from "./scanner.js";
import { createCamera } from "./camera.js";
import { createPageEditor } from "./page-editor.js";
import { createDrivePanel } from "./drive-panel.js";
import { reviewSpine, renderLeaf } from "./spread.js";
import { archive, unpack, db, listProjects } from "./autosave.js";
import * as drive from "./drive.js";
const icons = {
  LayoutGrid,
  FileText,
  Signature,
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
const modal = $("modal");
let project,
  index = 0,
  revision = 0,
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
      modal.close();
      notify(e?.message || "Could not complete this action. Please try again.");
    }
  };
  parent.append(b);
  return b;
}
modal.addEventListener("close", () => {
  if (!modal.open) modal.replaceChildren();
});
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
        try {
          localStorage.theme = key;
        } catch {
          notify(
            "Theme applied for this session only. Browser storage is unavailable.",
          );
        }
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
  const owner = project;
  for (const f of files) {
    if (owner !== project) return;
    const url = URL.createObjectURL(f);
    try {
      const im = await decode(url);
      if (owner !== project) return;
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
const { adjustCorners, crop } = createPageEditor({
  $,
  action,
  paint,
  change,
  render,
  clearZoom,
  begin: () => ++revision,
  isCurrent: (token) => token === revision,
});
const camera = createCamera({
  modal,
  popup,
  action,
  paint,
  add,
  pickImages,
  adjustCorners,
  current,
  pageCount: () => project.pages.length,
});
$("camera").onclick = () => camera();
$("openBook").onclick = () => camera(true);
function render() {
  const task = renderEditor();
  const token = revision;
  return task.catch(() => {
    if (token !== revision) return;
    $("preview").textContent =
      "Could not preview this page. Try another page or undo your last edit.";
    notify("Preview unavailable. Your project has not been deleted.");
  });
}
async function renderEditor() {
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
  for (const canvas of $("preview").querySelectorAll("canvas"))
    canvas.width = 0;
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
    b.firstChild.loading = "lazy";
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
    if (pages.length > 1)
      bindPageDrag(item, page, {
        pages,
        current,
        selectedPages,
        onMove(order, focus) {
          if (project.pages !== pages) return;
          project.pages = order;
          index = order.indexOf(focus);
          change();
        },
      });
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
  if (token !== revision) {
    c.width = 0;
    return;
  }
  $("preview").append(c);
  enableZoom(c);
  updateScope();
  cropBtn.disabled = false;
  adjust.disabled = false;
  thumbnail(p, c);
  checkpoint.pages[index].thumb = p.thumb;
  list.children[index].querySelector("img").src = p.thumb;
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
  clearZoom();
  $("toolbar").replaceChildren();
  $("filters").replaceChildren();
  for (const canvas of $("preview").querySelectorAll("canvas"))
    canvas.width = 0;
  $("preview").replaceChildren();
  $("pages").replaceChildren();
  $("studio").hidden = true;
  $("home").hidden = false;
  if (!location.hash.startsWith("#receive="))
    history.replaceState(null, "", location.pathname);
  const list = $("saved");
  list.textContent = "Loading projects…";
  $("search").value = "";
  try {
    const saved = (await listProjects()).sort(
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
        const p = record;
        const row = document.createElement("div");
        row.className = "saved-item";
        const open = action(
          row,
          p.name,
          async () => {
            open.disabled = true;
            open.setAttribute("aria-busy", "true");
            let full;
            try {
              full = await db("get", record.id);
            } finally {
              open.disabled = false;
              open.removeAttribute("aria-busy");
            }
            if (!row.isConnected || $("home").hidden) return;
            if (!full) throw Error("This project is no longer available.");
            const savedScan = unpack(full);
            load(savedScan.project, savedScan);
          },
          "saved-open",
        );
        open.replaceChildren();
        if (record.cover) {
          const img = document.createElement("img");
          img.alt = "";
          img.loading = "lazy";
          img.src = record.cover;
          open.append(img);
        } else open.innerHTML = icon("files");
        const title = document.createElement("span");
        title.textContent = p.name;
        const details = document.createElement("p");
        details.textContent =
          record.count +
          (record.count === 1 ? " page" : " pages") +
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
  const previous = project;
  const saved = await readProject(record);
  if (previous !== project) return;
  const p = saved.project;
  p.id = Date.now();
  load(p, saved.current ? saved : undefined);
  if (saved.current && project === p) {
    await persist();
    if (file) drive.attach(p.id, file, p.updated);
    refreshDrive();
  }
}
const { refreshDrive, drivePanel } = createDrivePanel({
  $,
  modal,
  popup,
  action,
  notify,
  persist,
  openRecord,
  getProject: () => project,
  getCheckpoint: () => checkpoint,
  makeArchive: () => archive(project, past, checkpoint, future),
});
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
$("exportBtn").onclick = () => {
  if (!current()) return notify("Add a page before exporting");
  openExport({
    modal,
    popup,
    action,
    download,
    baseName: filename(),
    index,
    allPages: project.pages,
    pages: targetPages(),
    selection: selectionNumbers(),
  });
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
  zoomObserver = undefined;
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
  let share;
  try {
    ({ share } = await import("./share.js"));
  } catch {
    notify("Could not load sharing. Check your connection and try again.");
    return;
  }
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
