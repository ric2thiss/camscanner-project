// WaveScan writes canvas JPEGs. Check the frame before allocating a decoder.
const prefix = "data:image/jpeg;base64,";
export function validateScan(src) {
  if (
    typeof src !== "string" ||
    !src.startsWith(prefix) ||
    src.length > 32 * 1024 * 1024
  )
    throw Error("Invalid or oversized scan.");
  const bytes = atob(src.slice(prefix.length, prefix.length + 65536));
  const byte = (i) => bytes.charCodeAt(i);
  const word = (i) => byte(i) * 256 + byte(i + 1);
  if (word(0) !== 0xffd8) throw Error("Expected a JPEG scan.");
  let i = 2;
  while (i + 4 <= bytes.length && byte(i) === 255) {
    while (byte(i) === 255) i++;
    const marker = byte(i++);
    const size = word(i);
    if (size < 2 || marker === 0xda || marker === 0xd9) break;
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      const height = word(i + 3),
        width = word(i + 5);
      if (
        size >= 8 &&
        width > 0 &&
        height > 0 &&
        width <= 8192 &&
        height <= 8192 &&
        width * height <= 16777216
      )
        return;
      break;
    }
    i += size;
  }
  throw Error("Unsupported or oversized JPEG scan.");
}

export function readPart(part, index, expected) {
  if (
    !Number.isInteger(part?.count) ||
    part.count < 1 ||
    part.count > 96 ||
    (index > 0 && part.count !== expected) ||
    typeof part.data !== "string" ||
    part.data.length > 1398104
  )
    throw Error("Invalid transfer information.");
  const raw = atob(part.data);
  if (
    !raw.length ||
    raw.length > 1048576 ||
    (index < part.count - 1 && raw.length !== 1048576)
  )
    throw Error("Incomplete transfer.");
  return Uint8Array.from(raw, (x) => x.charCodeAt(0));
}
