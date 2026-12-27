// Store each scan once, even when it appears in every undo and redo step.
const imageKeys = ["src", "original", "thumb"];
export function archive(project, past, current, future) {
  const images = [],
    ids = new Map();
  function encode(page) {
    const copy = { ...page };
    for (const key of imageKeys) {
      const image = page[key];
      if (!image) continue;
      if (!ids.has(image)) {
        ids.set(image, images.length);
        images.push(image);
      }
      copy[key] = ids.get(image);
    }
    return copy;
  }
  const timeline = [...past, current, ...future.slice().reverse()].map(
    (state) => ({
      ...state,
      pages: state.pages.map(encode),
    }),
  );
  return {
    id: project.id,
    name: project.name,
    updated: Date.now(),
    timeline,
    cursor: past.length,
    images,
  };
}
export function unpack(record) {
  if (!record.timeline) return { project: record };
  const { id, updated, images, cursor } = record;
  const timeline = record.timeline.map((state) => ({
    ...state,
    pages: state.pages.map((page) => {
      const copy = { ...page };
      for (const key of imageKeys)
        if (Number.isInteger(copy[key])) copy[key] = images[copy[key]];
      return copy;
    }),
  }));
  const current = timeline[cursor];
  return {
    project: {
      id,
      updated,
      name: current.name,
      pages: current.pages.map((p) => ({ ...p })),
    },
    current,
    past: timeline.slice(0, cursor),
    future: timeline.slice(cursor + 1).reverse(),
  };
}

let connection;
function open() {
  if (!connection)
    connection = new Promise((resolve, reject) => {
      const request = indexedDB.open("wavescan", 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore("projects", { keyPath: "id" });
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => {
          database.close();
          connection = null;
        };
        database.onclose = () => {
          connection = null;
        };
        resolve(database);
      };
    }).catch((error) => {
      connection = null;
      throw error;
    });
  return connection;
}
export async function db(method, arg) {
  const database = await open();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(
      "projects",
      method === "get" || method === "getAll" ? "readonly" : "readwrite",
    );
    const store = tx.objectStore("projects");
    const op = method === "getAll" ? store.getAll() : store[method](arg);
    tx.oncomplete = () => resolve(op.result);
    tx.onabort = () => reject(tx.error);
  });
}
