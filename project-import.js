import { validateScan } from "./scan-validation.js";
import { unpack } from "./autosave.js";
import { controls } from "./filters.js";
import { decode, processPage, thumbnail, presets } from "./imaging.js";
export async function readProject(record) {
  try {
    return await validateProject(record);
  } catch (cause) {
    throw new Error(
      "Could not open this project. Check that the .wavescan file is complete and undamaged.",
      { cause },
    );
  }
}
async function validateProject(record) {
  if (!record || typeof record !== "object") throw Error();

  if (
    record.timeline !== undefined &&
    (!Array.isArray(record.timeline) ||
      !record.timeline.length ||
      record.timeline.length > 41 ||
      !Number.isInteger(record.cursor) ||
      record.cursor < 0 ||
      record.cursor >= record.timeline.length ||
      !Array.isArray(record.images))
  )
    throw Error();
  for (const state of record.timeline ?? []) {
    if (!Array.isArray(state.pages)) throw Error();
    for (const page of state.pages) {
      for (const field of ["src", "original", "thumb"]) {
        const ref = page[field];
        if (field !== "src" && ref === undefined) continue;
        if (!Number.isInteger(ref) || ref < 0 || ref >= record.images.length)
          throw Error();
      }
    }
  }
  const saved = unpack(record);
  const p = saved.project;
  const states = saved.current
    ? [...saved.past, saved.current, ...saved.future]
    : [p];
  const dimensions = new Map();
  async function measure(src) {
    if (!dimensions.has(src)) {
      validateScan(src);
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
      else if (!dimensions.has(page.thumb)) await measure(page.thumb);
      if (page.original !== undefined) {
        if (
          typeof page.original !== "string" ||
          !page.original.startsWith("data:image/jpeg;base64,")
        )
          throw Error();
        await measure(page.original);
      }
      if (
        page.edgePoints != null &&
        (!Array.isArray(page.edgePoints) ||
          page.edgePoints.length !== 4 ||
          page.edgePoints.some(
            (edge) =>
              !Array.isArray(edge) ||
              edge.length > 256 ||
              edge.some(
                (pt) =>
                  !Array.isArray(pt) ||
                  pt.length !== 2 ||
                  !pt.every(Number.isFinite),
              ),
          ))
      )
        throw Error();
      if (page.spine != null && !["left", "right"].includes(page.spine))
        throw Error();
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
  return saved;
}
