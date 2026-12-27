import { canvas, decode } from "./imaging.js";
import { detect, edgeCurve } from "./scanner.js";
import { renderLeaf } from "./spread.js";
export function createPageEditor({
  $,
  action,
  paint,
  change,
  render,
  clearZoom,
  begin,
  isCurrent,
}) {
  async function adjustCorners(p) {
    clearZoom();
    const token = begin(),
      original = p.original || p.src;
    const im = await decode(original);
    if (!isCurrent(token)) return;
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
    const outline = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "svg",
    );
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
        if (
          t < 0.01 ||
          t > 0.99 ||
          list.some((pt) => Math.abs(pt[0] - t) < 0.01)
        )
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
          points[i] = [
            Math.max(0, Math.min(w, x)),
            Math.max(0, Math.min(h, y)),
          ];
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
  return { adjustCorners, crop };
}
