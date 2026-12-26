// Work on a small frame for tracking, then resample the original only on capture.
const sample = document.createElement("canvas");
const context = sample.getContext("2d", { willReadFrequently: true });
const cross = ([x, y], [u, v], [s, t]) => (u - x) * (t - y) - (v - y) * (s - x);
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function corners(points) {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  function half(list) {
    const out = [];
    for (const p of list) {
      while (
        out.length > 1 &&
        cross(out[out.length - 2], out[out.length - 1], p) <= 0
      )
        out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  }
  const hull = half(points).concat(half(points.reverse()));
  while (hull.length > 4) {
    const areas = hull.map((p, i) =>
      cross(
        hull[(i + hull.length - 1) % hull.length],
        p,
        hull[(i + 1) % hull.length],
      ),
    );
    hull.splice(areas.indexOf(Math.min(...areas)), 1);
  }
  if (hull.length !== 4) return;
  const sums = hull.map(([x, y]) => x + y);
  const start = sums.indexOf(Math.min(...sums));
  return hull.slice(start).concat(hull.slice(0, start));
}

// Search perpendicular to each chord for the outside of this connected
// component. Starting outside keeps printed lines from becoming page edges.
function traceSide(a, b, depth, mask, gray, w, h) {
  const length = distance(a, b),
    dx = b[0] - a[0],
    dy = b[1] - a[1];
  const radius = Math.floor(Math.min(depth * 0.22, length * 0.24));
  const samples = [];
  for (let k = 1; k < 48; k++) {
    const x = a[0] + (dx * k) / 48,
      y = a[1] + (dy * k) / 48;
    function at(d) {
      const u = Math.round(x - (dy * d) / length),
        v = Math.round(y + (dx * d) / length);
      return u < 0 || u >= w || v < 0 || v >= h ? -1 : v * w + u;
    }
    for (let d = -radius; d <= radius; d++) {
      if (mask[at(d)] !== 2) continue;
      if (gray[at(d + 2)] - gray[at(d - 2)] > 12) samples.push([k, d]);
      break;
    }
  }
  if (samples.length < 26) return;
  const knots = [];
  for (let k = 8; k < 48; k += 8) {
    const local = samples
      .filter(([i]) => Math.abs(i - k) <= 3)
      .map(([, d]) => d)
      .sort((a, b) => a - b);
    if (local.length < 3) return;
    knots.push([k / 48, local[Math.floor(local.length / 2)] / length]);
  }
  const curve = edgeCurve(knots);
  const support =
    samples.filter(([k, d]) => Math.abs(d - curve(k / 48) * length) < 3)
      .length / 47;
  const curved = knots.filter(([, d]) => Math.abs(d) * length >= 2).length >= 2;
  return { support, knots: curved ? knots : [[0.5, 0]], curved };
}

export function detect(source, result = {}) {
  const width = source.videoWidth || source.width,
    height = source.videoHeight || source.height;
  if (!width || !height) return;
  const scale = 360 / Math.max(width, height);
  const w = (sample.width = Math.round(width * scale)),
    h = (sample.height = Math.round(height * scale));
  if (Math.min(w, h) < 30) return;
  context.drawImage(source, 0, 0, w, h);
  const pixels = context.getImageData(0, 0, w, h).data,
    n = w * h;
  const gray = new Uint8Array(n),
    queue = new Int32Array(n);
  for (let i = 0; i < n; i++)
    gray[i] = (pixels[4 * i] + 2 * pixels[4 * i + 1] + pixels[4 * i + 2]) / 4;
  let best,
    score = 0;
  for (const level of [225, 195, 165, 135, 105, 75]) {
    const mask = gray.map((v) => (v >= level ? 1 : 0));
    // Join pages separated by a narrow dark gutter for the outer contour only.
    if (result.book) {
      for (let y = 0; y < h; y++) {
        let last = -w;
        for (let x = 0; x < w; x++)
          if (mask[y * w + x]) {
            if (x - last < w * 0.095 && x - last > 1)
              mask.fill(1, y * w + last + 1, y * w + x);
            last = x;
          }
      }
    }
    for (let seed = 0; seed < n; seed++) {
      if (!mask[seed]) continue;
      let size = 1;
      queue[0] = seed;
      mask[seed] = 0;
      for (let k = 0; k < size; k++) {
        const i = queue[k];
        for (const j of [i - w, i + w, i - 1, i + 1]) {
          if (
            !mask[j] ||
            (j === i - 1 && i % w === 0) ||
            (j === i + 1 && j % w === 0)
          )
            continue;
          mask[j] = 0;
          queue[size++] = j;
        }
      }
      if (size < n * 0.08 || size > n * 0.96) continue;
      const left = new Int32Array(h).fill(w),
        right = new Int32Array(h).fill(-1);
      for (let k = 0; k < size; k++) {
        const x = queue[k] % w,
          y = Math.floor(queue[k] / w);
        left[y] = Math.min(left[y], x);
        right[y] = Math.max(right[y], x);
      }
      const points = [];
      for (let y = 0; y < h; y++)
        if (right[y] >= 0) points.push([left[y], y], [right[y], y]);
      const q = corners(points);
      if (!q || q.some(([x, y]) => x < 1 || y < 1 || x >= w - 1 || y >= h - 1))
        continue;
      const area = (cross(q[0], q[1], q[2]) + cross(q[0], q[2], q[3])) / 2;
      if (size / area < 0.5 || size / area > 1.35) continue;
      for (let k = 0; k < size; k++) mask[queue[k]] = 2;
      const sides = q.map((a, i) => {
        const b = q[(i + 1) % 4];
        return traceSide(a, b, area / distance(a, b), mask, gray, w, h);
      });
      for (let k = 0; k < size; k++) mask[queue[k]] = 0;
      if (sides.some((s) => !s)) continue;
      const support = Math.min(...sides.map((s) => s.support));
      if (support > 0.55 && area * support > score) {
        result.edgePoints = sides.some((s) => s.curved)
          ? sides.map((s) => s.knots)
          : undefined;
        score = area * support;
        best = q.map(([x, y]) => [
          ((x + 0.5) * width) / w,
          ((y + 0.5) * height) / h,
        ]);
      }
    }
  }
  return best;
}

// Project the unit square onto the detected quadrilateral with a homography.
// Each knot stores distance along the edge and perpendicular offset, both in edge lengths.
export function edgeCurve(knots) {
  const p = [[0, 0], ...knots, [1, 0]];
  const slope = p.slice(1).map(([t, k], i) => (k - p[i][1]) / (t - p[i][0]));
  const tangent = p.map((_, i) => {
    const a = slope[i - 1],
      b = slope[i];
    if (i === 0) return b;
    if (i === p.length - 1) return a;
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return (t) => {
    if (knots.length === 1 && knots[0][0] === 0.5)
      return 4 * t * (1 - t) * knots[0][1];
    let i = 0;
    while (i < p.length - 2 && p[i + 1][0] < t) i++;
    const span = p[i + 1][0] - p[i][0],
      u = (t - p[i][0]) / span;
    return (
      p[i][1] +
      (p[i + 1][1] - p[i][1]) * u * u * (3 - 2 * u) +
      span * u * (1 - u) * ((1 - u) * tangent[i] - u * tangent[i + 1])
    );
  };
}
export function straighten(source, q, bends) {
  const [a, b, c, d] = q;
  const w = Math.round(Math.max(distance(a, b), distance(d, c)));
  const h = Math.round(Math.max(distance(a, d), distance(b, c)));
  const delta = [a[0] - b[0] + c[0] - d[0], a[1] - b[1] + c[1] - d[1]];
  const det = cross(c, b, d);
  const g = (delta[0] * (d[1] - c[1]) - delta[1] * (d[0] - c[0])) / det;
  const j = ((b[0] - c[0]) * delta[1] - (b[1] - c[1]) * delta[0]) / det;
  const sw = source.width,
    sh = source.height;
  const input = source.getContext("2d").getImageData(0, 0, sw, sh).data;
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  const ctx = out.getContext("2d"),
    image = ctx.createImageData(w, h),
    pixels = image.data;
  // Sample each curve once per output row or column in perspective coordinates.
  const offsets = bends?.map((knots, i) => {
    const curve = edgeCurve(knots),
      a = q[i],
      b = q[(i + 1) % 4];
    const weights = [1, 1 + g, 1 + g + j, 1 + j],
      n = i % 2 ? h : w;
    return Array.from({ length: n }, (_, k) => {
      const z = 0.005 + (0.99 * k) / n,
        t = i >= 2 ? 1 - z : z;
      const end = t * weights[(i + 1) % 4];
      const f = curve(end / ((1 - t) * weights[i] + end));
      return [(a[1] - b[1]) * f, (b[0] - a[0]) * f];
    });
  });
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = 0.005 + (0.99 * x) / w,
        v = 0.005 + (0.99 * y) / h;
      const divisor = 1 + g * u + j * v;
      const s = (1 - u - v) / divisor,
        t = ((1 + g) * u) / divisor,
        r = ((1 + j) * v) / divisor;
      let dx = 0,
        dy = 0;
      if (offsets) {
        const top = offsets[0][x],
          right = offsets[1][y],
          bottom = offsets[2][x],
          left = offsets[3][y];
        dx =
          (1 - v) * top[0] + v * bottom[0] + (1 - u) * left[0] + u * right[0];
        dy =
          (1 - v) * top[1] + v * bottom[1] + (1 - u) * left[1] + u * right[1];
      }
      const X = Math.min(
        sw - 1.001,
        Math.max(0, a[0] * s + b[0] * t + d[0] * r + dx - 0.5),
      );
      const Y = Math.min(
        sh - 1.001,
        Math.max(0, a[1] * s + b[1] * t + d[1] * r + dy - 0.5),
      );
      const fx = X % 1,
        fy = Y % 1,
        offset = 4 * (Math.floor(Y) * sw + Math.floor(X)),
        target = 4 * (y * w + x);
      for (let k = 0; k < 3; k++) {
        const i = offset + k,
          m = i + 4 * sw;
        pixels[target + k] =
          (1 - fy) * ((1 - fx) * input[i] + fx * input[i + 4]) +
          fy * ((1 - fx) * input[m] + fx * input[m + 4]);
      }
      pixels[target + 3] = 255;
    }
  ctx.putImageData(image, 0, 0);
  return out;
}
