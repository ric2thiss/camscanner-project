import { straighten } from "./scanner.js";

const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const median = (values) =>
  values.sort((a, b) => a - b)[Math.floor(values.length / 2)];

// Sample the spread in page coordinates so a rotated book still has a
// roughly vertical gutter. Score lines across many rows to reject text.
export function splitBook(source, quad, edges) {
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
  const north = spineEnd(false),
    south = spineEnd(true);
  return [
    [a, north, south, d],
    [north, b, c, south],
  ].map((corners, side) => {
    const knots = [[], [], [], []];
    const outer = side ? 1 : 3;
    knots[outer] = edges?.[outer] || [[0.5, 0]];
    knots[side ? 3 : 1] = [[0.5, 0]];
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
    const gain =
      1 +
      Math.min(1, (1 - x / band) * 4) *
        Math.max(0, Math.min(3, target / Math.max(1, local)) - 1);
    for (let y = 0; y < h; y++) {
      const i = index(x, y);
      for (let k = 0; k < 3; k++) data[i + k] *= gain;
    }
  }
  ctx.putImageData(image, start, 0);
  return page;
}
