import { enhance } from "./filters.js";
export const presets = [
  "Original",
  "Enhance",
  "Grayscale",
  "B&W",
  "White paper",
  "Sharpen",
];
export function canvas(w, h) {
  return Object.assign(document.createElement("canvas"), {
    width: w,
    height: h,
  });
}
export async function decode(src) {
  const im = new Image();
  im.src = src;
  await im.decode();
  return im;
}
export async function processPage(p, maxSize = Infinity) {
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
  im.removeAttribute("src");
  if (p.filter || p.adjustments)
    enhance(ctx, c.width, c.height, p.filter, p.adjustments);
  return c;
}
export function thumbnail(p, c) {
  const thumb = canvas(
    150,
    Math.min(900, Math.max(1, (150 * c.height) / c.width)),
  );
  thumb.getContext("2d").drawImage(c, 0, 0, thumb.width, thumb.height);
  p.thumb = thumb.toDataURL("image/jpeg");
  thumb.width = 0;
}
