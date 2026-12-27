// Estimate local paper brightness using bright pixels in overlapping neighborhoods.
export const controls = ["Brightness", "Contrast", "Sharpness", "Whiteness"];
export function enhance(ctx, w, h, mode, adjustments = {}) {
  const brightness = (adjustments.Brightness || 0) * 1.6;
  const contrast = 2 ** ((adjustments.Contrast || 0) / 65);
  const sharpness = (adjustments.Sharpness || 0) / 40;
  const white = (adjustments.Whiteness || 0) / 100;
  const pixels = ctx.getImageData(0, 0, w, h),
    d = pixels.data;
  const gray = new Uint8Array(w * h);
  for (let i = 0; i < gray.length; i++)
    gray[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  const size = Math.max(16, Math.round(Math.min(w, h) / 22)),
    cols = Math.ceil(w / size) + 1,
    rows = Math.ceil(h / size) + 1;
  const paper = new Float32Array(cols * rows);
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const hist = new Uint32Array(256);
      let n = 0;
      for (
        let v = Math.max(0, (y - 1) * size);
        v < Math.min(h, (y + 1) * size);
        v += 2
      )
        for (
          let u = Math.max(0, (x - 1) * size);
          u < Math.min(w, (x + 1) * size);
          u += 2
        ) {
          hist[gray[v * w + u]]++;
          n++;
        }
      let k = 255,
        count = 0;
      while (k > 60 && (count += hist[k]) < n * 0.18) k--;
      paper[y * cols + x] = k;
    }
  const r = Math.max(1, Math.round(Math.min(w, h) / 850));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x,
        l = gray[i],
        u = x / size,
        v = y / size,
        s = Math.floor(v) * cols + Math.floor(u),
        fx = u % 1,
        fy = v % 1;
      const light =
        (paper[s] * (1 - fx) + paper[s + 1] * fx) * (1 - fy) +
        (paper[s + cols] * (1 - fx) + paper[s + cols + 1] * fx) * fy;
      const blur =
        (gray[i - Math.min(x, r)] +
          gray[i + Math.min(w - x - 1, r)] +
          gray[i - Math.min(y, r) * w] +
          gray[i + Math.min(h - y - 1, r) * w]) /
        4;
      const detail =
        Math.abs(l - blur) < 2 ? 0 : Math.max(-38, Math.min(38, l - blur));
      const ink = (light - l - 0.65 * detail) / light;
      for (let j = 4 * i; j < 4 * i + 3; j++) {
        if (mode === 1)
          d[j] =
            (d[j] + detail * 0.8) * Math.min(1.65, 250 / light) * 1.12 - 25;
        if (mode === 2) d[j] = (l + detail * 0.55) * 1.09 - 12;
        if (mode === 3) d[j] = ink > 0.145 || l < 48 ? 0 : 255;
        if (mode === 4) d[j] = l < 45 ? 0 : 255 - 470 * (ink - 0.035);
        if (mode === 5) d[j] += detail * 1.4;
        if (white || brightness || sharpness || contrast !== 1) {
          const tone = d[j] + detail * sharpness;
          const paperTone = 255 - 390 * (ink - 0.04);
          const highlights = Math.max(0, Math.min(1, (tone - 55) / 85));
          const lifted =
            tone +
            white * highlights * Math.max(0, Math.min(255, paperTone) - tone);
          d[j] = (lifted - 128) * contrast + 128 + brightness;
        }
      }
    }
  ctx.putImageData(pixels, 0, 0);
}
