import { straighten, edgeCurve } from "./scanner.js";

const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const median = (values) =>
  values.sort((a, b) => a - b)[Math.floor(values.length / 2)];

// Sample the spread in page coordinates so a rotated book still has a
// roughly vertical gutter. Score lines across many rows to reject text.
export function splitBook(source, quad, edges, manual) {
  const w = source.width,
    h = source.height;
  const [a, b, c, d] = quad || [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ];
  const sw = Math.min(w, 800),
    sh = Math.round((h * sw) / w);
  const sample = document.createElement("canvas");
  sample.width = sw;
  sample.height = sh;
  const ctx = sample.getContext("2d");
  ctx.drawImage(source, 0, 0, sw, sh);
  const pixels = ctx.getImageData(0, 0, sw, sh).data;
  function at(u, v) {
    const [x, y] = mix(mix(a, b, u), mix(d, c, u), v);
    if (x < 0 || x >= w || y < 0 || y >= h) return 0;
    const i = 4 * (Math.floor((y * sh) / h) * sw + Math.floor((x * sw) / w));
    return (pixels[i] + 2 * pixels[i + 1] + pixels[i + 2]) / 4;
  }
  const rows = Array.from({ length: 51 }, (_, i) => {
    const v = 0.1 + (0.8 * i) / 50;
    const row = Array.from({ length: 401 }, (_, x) => at(x / 400, v));
    const paper = median(row.slice(80, 320));
    return { v, row, paper };
  });
  let best = -Infinity,
    top = 0.5,
    bottom = 0.5;
  for (let mid = 120; mid <= 280; mid++)
    for (let tilt = -48; tilt <= 48; tilt += 2) {
      let score = 0;
      for (const { v, row, paper } of rows) {
        const x = Math.round(mid + tilt * (v - 0.5));
        const dark = paper - (row[x - 1] + 2 * row[x] + row[x + 1]) / 4;
        const shoulders = Math.min(row[x - 23], row[x + 23]);
        score +=
          Math.min(135, dark) * 0.75 + Math.min(100, shoulders - row[x]) * 0.25;
      }
      score =
        score / rows.length -
        0.12 * Math.abs(mid - 200) -
        0.08 * Math.abs(tilt);
      if (score > best) {
        best = score;
        top = (mid - tilt / 2) / 400;
        bottom = (mid + tilt / 2) / 400;
      }
    }
  if (best < 12) top = bottom = 0.5;
  // Track a continuous dark valley across rows. Penalize jumps between
  // neighboring rows so isolated print does not pull the path off the fold.
  const track = [];
  let scores = new Float32Array(401);
  for (const { v, row, paper } of rows) {
    const next = new Float32Array(401).fill(-Infinity),
      prev = new Int16Array(401);
    const center = 400 * (top + (bottom - top) * v);
    for (let x = 85; x <= 315; x++) {
      const shade = (row[x - 1] + row[x] * 2 + row[x + 1]) / 4;
      const shoulders = Math.min(row[x - 21], row[x + 21]);
      let value = -Infinity;
      for (let j = x - 6; j <= x + 6; j++) {
        const candidate = scores[j] - 1.6 * (x - j) ** 2;
        if (candidate > value) {
          value = candidate;
          prev[x] = j;
        }
      }
      next[x] =
        value +
        Math.min(160, paper - shade) * 0.55 +
        (shoulders - shade) * 0.45 -
        0.16 * Math.abs(x - center);
    }
    scores = next;
    track.push(prev);
  }
  let cursor = scores.indexOf(Math.max(...scores));
  const path = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    path[i] = cursor;
    cursor = track[i][cursor];
  }
  const confidence = median(
    rows.map(({ row, paper }, i) => paper - row[path[i]]),
  );
  if (confidence > 16) {
    top =
      (median(path.slice(0, 4)) - (0.14 * (path[8] - path[0])) / 0.128) / 400;
    bottom =
      (median(path.slice(-4)) + (0.14 * (path[50] - path[42])) / 0.128) / 400;
  }
  // Trace the two leaves separately. Estimate the hidden tips of the
  // spine from nearby paper, where the shadow is lighter.
  function border(u, lower) {
    const samples = [];
    for (let j = -3; j <= 3; j++) {
      const x = u + j * 0.003;
      const inside = median(
        [0.18, 0.22, 0.26, 0.3, 0.34].map((v) => at(x, lower ? 1 - v : v)),
      );
      const threshold = Math.max(55, inside * 0.62);
      for (let i = -60; i <= 80; i++) {
        const v = lower ? 1 - i / 500 : i / 500;
        if (
          at(x, v) > threshold &&
          at(x, v + (lower ? -0.006 : 0.006)) > threshold
        ) {
          samples.push(v);
          break;
        }
      }
    }
    return samples.length >= 3 ? median(samples) : lower ? 1 : 0;
  }
  const spineEnd = (lower) => {
    const u = lower ? bottom : top;
    const v = (border(u - 0.035, lower) + border(u + 0.035, lower)) / 2;
    return mix(mix(a, b, u), mix(d, c, u), v);
  };
  const north = manual?.north ?? spineEnd(false),
    south = manual?.south ?? spineEnd(true);
  const automatic = [0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875].map((t) => {
    if (confidence <= 16) return [t, 0];
    const i = Math.round((t - 0.1) / 0.016);
    const u = median(path.slice(i - 1, i + 2)) / 400;
    const [x, y] = mix(mix(a, b, u), mix(d, c, u), t);
    const dx = south[0] - north[0],
      dy = south[1] - north[1];
    const offset =
      ((y - north[1]) * dx - (x - north[0]) * dy) / (dx * dx + dy * dy);
    return [t, Math.max(-0.25, Math.min(0.25, offset))];
  });
  if (manual) {
    const fraction = ([x, y], [u, v], [s, t]) =>
      ((x - u) * (s - u) + (y - v) * (t - v)) / ((s - u) ** 2 + (t - v) ** 2);
    top = fraction(north, a, b);
    bottom = fraction(south, d, c);
  }
  return [
    [a, north, south, d],
    [north, b, c, south],
  ].map((corners, side) => {
    const knots = [[], [], [], []];
    const outer = side ? 1 : 3;
    knots[outer] = edges?.[outer] || [[0.5, 0]];
    const spine = manual?.knots ?? automatic;
    knots[side ? 3 : 1] = side
      ? spine.map(([t, k]) => [1 - t, -k]).reverse()
      : spine;
    for (const i of [0, 2]) {
      const lower = i === 2;
      const split = lower ? bottom : top;
      const p = corners[i],
        q = corners[(i + 1) % 4],
        dx = q[0] - p[0],
        dy = q[1] - p[1];
      for (let j = 1; j <= 5; j++) {
        const t = j / 6,
          f = lower ? 1 - t : t;
        const u = side ? split + (1 - split) * f : split * f;
        const v = border(u, lower);
        const [x, y] = mix(mix(a, b, u), mix(d, c, u), v);
        const k = ((y - p[1]) * dx - (x - p[0]) * dy) / (dx * dx + dy * dy);
        knots[i].push([t, Math.abs(k) < 0.25 ? k : 0]);
      }
    }
    return { corners, edgePoints: knots, spine: side ? "left" : "right" };
  });
}

export function reviewSpine(source, quad, edges) {
  const [initial] = splitBook(source, quad, edges);
  const [a, start, end, d] = initial.corners;
  const [, b, c] = quad || [
    a,
    [source.width, 0],
    [source.width, source.height],
  ];
  const dialog = document.createElement("dialog");
  dialog.className = "spine-review";
  dialog.innerHTML = `<div class="row">Adjust book spine</div>
    <p>Drag the blue ends to align the split. Tap the line to add points and drag the orange points along the fold.</p>
    <canvas aria-label="Book spine preview"></canvas>
    <div class="spine-tools"><button class="outline">Reset</button><button class="outline">Remove point</button></div>
    <div class="spine-tools"><button>Cancel</button><button class="primary">Split pages</button></div>`;
  document.body.append(dialog);
  const [reset, remove, cancel, apply] = dialog.querySelectorAll("button");
  const view = dialog.querySelector("canvas"),
    ctx = view.getContext("2d");
  const w = (view.width = source.width),
    h = (view.height = source.height);
  let north, south, knots, selected, drag;
  const init = () => {
    north = [...start];
    south = [...end];
    knots = initial.edgePoints[1].map((point) => [...point]);
    selected = drag = null;
    draw();
  };
  function pos([t, k]) {
    const [x, y] = mix(north, south, t);
    return [x + (north[1] - south[1]) * k, y + (south[0] - north[0]) * k];
  }
  function project(x, y) {
    const dx = south[0] - north[0],
      dy = south[1] - north[1],
      len = dx * dx + dy * dy;
    return [
      ((x - north[0]) * dx + (y - north[1]) * dy) / len,
      ((y - north[1]) * dx - (x - north[0]) * dy) / len,
    ];
  }
  const cross = ([x, y], [u, v], [s, t]) =>
    (u - x) * (t - y) - (v - y) * (s - x);
  function draw() {
    const scale = w / view.getBoundingClientRect().width;
    const curve = edgeCurve(knots);
    const leaves = [
      [a, north, south, d],
      [north, b, c, south],
    ];
    let valid = leaves.every((q) =>
      q.every(
        (p, i) => cross(p, q[(i + 1) % 4], q[(i + 2) % 4]) > w * h * 0.005,
      ),
    );
    ctx.drawImage(source, 0, 0);
    ctx.beginPath();
    for (let i = 0; i <= 240; i++) {
      const t = i / 240,
        p = pos([t, curve(t)]);
      if (
        cross(d, a, p) <= 0 ||
        cross(b, c, p) <= 0 ||
        p[0] < 0 ||
        p[0] > w ||
        p[1] < 0 ||
        p[1] > h
      )
        valid = false;
      ctx.lineTo(...p);
    }
    ctx.strokeStyle = "#14223c99";
    ctx.lineWidth = 5 * scale;
    ctx.stroke();
    ctx.strokeStyle = valid ? "#24ffce" : "#ff574e";
    ctx.lineWidth = 2.5 * scale;
    ctx.stroke();
    for (const point of [north, south, ...knots]) {
      const inner = knots.includes(point);
      ctx.beginPath();
      ctx.arc(
        ...(inner ? pos(point) : point),
        (inner ? 7 : 10) * scale,
        0,
        2 * Math.PI,
      );
      ctx.fillStyle = inner ? "#f58120" : "#2456ed";
      ctx.fill();
      ctx.strokeStyle = point === selected ? "#153aff" : "white";
      ctx.lineWidth = 2 * scale;
      ctx.stroke();
    }
    remove.disabled = !knots.includes(selected);
    apply.disabled = !valid;
  }
  function location(e) {
    const r = view.getBoundingClientRect();
    return [
      Math.max(0, Math.min(w, ((e.clientX - r.left) * w) / r.width)),
      Math.max(0, Math.min(h, ((e.clientY - r.top) * h) / r.height)),
    ];
  }
  view.onpointerdown = (e) => {
    if (drag) return;
    const [x, y] = location(e),
      scale = w / view.getBoundingClientRect().width;
    let closest = 17 * scale;
    selected = null;
    for (const point of [north, south, ...knots]) {
      const [u, v] = knots.includes(point) ? pos(point) : point;
      const dist = Math.hypot(u - x, v - y);
      if (dist < closest) {
        closest = dist;
        selected = point;
      }
    }
    if (!selected) {
      const [t] = project(x, y),
        k = edgeCurve(knots)(t);
      const [u, v] = pos([t, k]);
      if (
        t <= 0.01 ||
        t >= 0.99 ||
        Math.hypot(x - u, y - v) > 30 * scale ||
        knots.some((p) => Math.abs(p[0] - t) < 0.01)
      )
        return;
      selected = [t, k];
      knots.push(selected);
      knots.sort((a, b) => a[0] - b[0]);
    }
    drag = selected;
    view.setPointerCapture(e.pointerId);
    draw();
  };
  view.onpointermove = (e) => {
    if (!drag || !view.hasPointerCapture(e.pointerId)) return;
    const [x, y] = location(e);
    if (drag === north || drag === south) {
      if (Math.abs(y - (drag === north ? south : north)[1]) > h * 0.15) {
        drag[0] = x;
        drag[1] = y;
      }
    } else {
      const [t, k] = project(x, y),
        i = knots.indexOf(drag);
      drag[0] = Math.max(
        (knots[i - 1]?.[0] ?? 0) + 0.005,
        Math.min((knots[i + 1]?.[0] ?? 1) - 0.005, t),
      );
      drag[1] = k;
    }
    draw();
  };
  view.onlostpointercapture = () => (drag = null);
  reset.onclick = init;
  remove.onclick = () => {
    knots.splice(knots.indexOf(selected), 1);
    selected = null;
    draw();
  };
  cancel.onclick = () => dialog.close();
  apply.onclick = () => dialog.close("split");
  dialog.showModal();
  init();
  const observer = new ResizeObserver(draw);
  observer.observe(view);
  return new Promise((resolve) => {
    dialog.onclose = () => {
      observer.disconnect();
      dialog.remove();
      resolve(
        dialog.returnValue === "split"
          ? splitBook(source, quad, edges, { north, south, knots })
          : null,
      );
    };
  });
}

export function renderLeaf(source, points, knots, spine) {
  const page = straighten(source, points, knots);
  if (!spine) return page;
  const w = page.width,
    h = page.height,
    band = Math.ceil(w * 0.28);
  const ctx = page.getContext("2d"),
    start = spine === "left" ? 0 : w - band;
  const image = ctx.getImageData(start, 0, band, h),
    data = image.data;
  const index = (x, y) => 4 * (y * band + (start ? band - 1 - x : x));
  // Estimate paper brightness from the upper quartile, preserving dark ink.
  const paper = Array.from({ length: band }, (_, x) => {
    const levels = [];
    for (let y = 0; y < h; y += Math.max(1, Math.floor(h / 180))) {
      const i = index(x, y);
      levels.push((data[i] + 2 * data[i + 1] + data[i + 2]) / 4);
    }
    return levels.sort((a, b) => a - b)[Math.floor(levels.length * 0.78)];
  });
  const target = median(paper.slice(Math.floor(band * 0.78)));
  for (let x = 0; x < band; x++) {
    const local = median(paper.slice(Math.max(0, x - 2), x + 3));
    const step = Math.max(16, Math.round(h / 18));
    const gains = Array.from({ length: Math.ceil(h / step) + 1 }, (_, row) => {
      const levels = [];
      for (
        let y = Math.max(0, row * step - step);
        y < Math.min(h, row * step + step);
        y += Math.max(1, Math.floor(step / 20))
      ) {
        const i = index(x, y);
        levels.push((data[i] + 2 * data[i + 1] + data[i + 2]) / 4);
      }
      const light =
        levels.sort((a, b) => a - b)[Math.floor(levels.length * 0.72)] ?? local;
      return (
        1 +
        Math.min(1, (1 - x / band) * 4) *
          Math.max(
            0,
            Math.min(3, target / Math.max(1, local * 0.65, light)) - 1,
          )
      );
    });
    for (let y = 0; y < h; y++) {
      const row = Math.floor(y / step),
        fraction = y / step - row;
      const gain = gains[row] * (1 - fraction) + gains[row + 1] * fraction;
      const i = index(x, y);
      for (let k = 0; k < 3; k++) data[i + k] *= gain;
    }
  }
  ctx.putImageData(image, start, 0);
  return page;
}
