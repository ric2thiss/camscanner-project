const scope = "https://www.googleapis.com/auth/drive.appdata";
const api = "https://www.googleapis.com/drive/v3/files";
const upload = "https://www.googleapis.com/upload/drive/v3/files";
const fields =
  "id,name,version,modifiedTime,headRevisionId,sha256Checksum,appProperties";
// Public browser client supplied at build time. Never put a client secret here.
const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || "";
let script, session;
export const configured = !!clientId;
export function connected() {
  return session && session.until > Date.now();
}
export function disconnect() {
  session = null;
}
export function prepare() {
  if (!script)
    script = new Promise((resolve, reject) => {
      const tag = document.createElement("script");
      tag.src = "https://accounts.google.com/gsi/client";
      tag.onload = resolve;
      tag.onerror = () => {
        script = null;
        reject(Error("Google sign-in could not load. Check your connection."));
      };
      document.head.append(tag);
    });
  return script;
}
export function connect() {
  return new Promise((resolve, reject) => {
    const oauth = window.google.accounts.oauth2;
    const fail = () =>
      reject(
        Error("Drive access was not granted. Please reconnect to try again."),
      );
    oauth
      .initTokenClient({
        client_id: clientId,
        scope,
        include_granted_scopes: false,
        error_callback: fail,
        callback: (result) => {
          if (!result.access_token || !oauth.hasGrantedAllScopes(result, scope))
            return fail();
          session = {
            token: result.access_token,
            until: Date.now() + result.expires_in * 1000 - 30000,
          };
          resolve();
        },
      })
      .requestAccessToken({ prompt: "select_account" });
  });
}
async function request(url, options = {}) {
  if (!connected()) throw Error("Reconnect Google Drive to sync.");
  const active = session;
  let response;
  try {
    response = await fetch(url, {
      ...(typeof AbortSignal.timeout === "function"
        ? { signal: AbortSignal.timeout(120000) }
        : {}),
      ...options,
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      headers: { ...options.headers, Authorization: "Bearer " + active.token },
    });
  } catch (cause) {
    throw Error(
      "Drive did not respond. Check your connection and retry sync.",
      { cause },
    );
  }
  if (session !== active) throw Error("Drive disconnected.");
  if (response.status === 401) {
    disconnect();
    throw Error("Reconnect Google Drive to sync.");
  }
  if (response.status === 404)
    throw Error(
      "Backup unavailable. Check the Google account or start a new backup.",
    );
  if (response.status === 412) throw new RevisionConflict();
  if (!response.ok)
    throw Error(
      "Drive request failed (" +
        response.status +
        "). Check your connection, permissions and storage.",
    );
  return response;
}
export async function list() {
  const files = [];
  const query = new URLSearchParams({
    spaces: "appDataFolder",
    q: "trashed = false",
    fields: "nextPageToken,files(" + fields + ")",
    orderBy: "modifiedTime desc",
    pageSize: "100",
  });
  while (true) {
    const page = await (await request(api + "?" + query)).json();
    files.push(...page.files.filter((file) => file.name.endsWith(".wavescan")));
    if (!page.nextPageToken) return files;
    query.set("pageToken", page.nextPageToken);
  }
}
export async function read(file) {
  const url = api + "/" + encodeURIComponent(file.id);
  for (let attempt = 0; attempt < 3; attempt++) {
    const before = await metadata(file);
    const data = await (await request(url + "?alt=media")).json();
    const after = await metadata(file);
    if (sameContent(before, after)) {
      Object.assign(file, after);
      return data;
    }
  }
  throw Error("Drive is still updating this backup. Try again in a moment.");
}
class RevisionConflict extends Error {}

// Drive versions also advance for metadata changes. Prefer the actual content.
function sameContent(a, b) {
  for (const key of ["sha256Checksum", "headRevisionId", "version"]) {
    if (a[key] && b[key]) return a[key] === b[key];
  }
  return false;
}
async function metadata(file) {
  const response = await request(
    api + "/" + encodeURIComponent(file.id) + "?fields=" + fields + ",trashed",
  );
  const meta = await response.json();
  if (meta.trashed || !meta.version)
    throw Error(
      "Drive backup unavailable. Check the original backup before retrying.",
    );
  return { ...meta, etag: response.headers.get("etag") };
}
async function check(file) {
  const current = await metadata(file);
  if (!sameContent(file, current)) throw new RevisionConflict();
  return current;
}
export async function write(
  record,
  file,
  copyLabel = file?.appProperties?.waveCopy,
) {
  const active = session;
  try {
    return await uploadArchive(record, file, copyLabel, active);
  } catch (error) {
    if (!(error instanceof RevisionConflict) || !file || session !== active)
      throw error;
    // Never replay a stale timeline over another device's work.
    const label =
      new Date().toISOString().slice(0, 19).replace("T", " ") + " UTC";
    return uploadArchive(record, null, label, active);
  }
}
async function uploadArchive(record, file, copyLabel, active) {
  const current = file && (await check(file));
  if (active !== session) throw Error("Reconnect Google Drive to sync.");
  const body = JSON.stringify(record);
  const meta = {
    name:
      record.name +
      (copyLabel ? " (separate copy " + copyLabel + ")" : "") +
      ".wavescan",
    ...(copyLabel ? { appProperties: { waveCopy: copyLabel } } : {}),
    mimeType: "application/json",
  };
  if (!file) meta.parents = ["appDataFolder"];
  const path = file ? "/" + encodeURIComponent(file.id) : "";
  const start = await request(
    upload + path + "?uploadType=resumable&fields=" + fields,
    {
      method: file ? "PATCH" : "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Upload-Content-Type": meta.mimeType,
        ...(current?.etag ? { "If-Match": current.etag } : {}),
      },
      body: JSON.stringify(meta),
    },
  );
  const location = start.headers.get("Location");
  if (!location || new URL(location).origin !== "https://www.googleapis.com")
    throw Error("Drive did not return an upload address.");
  const latest = file && (await check(file));
  if (active !== session) throw Error("Reconnect Google Drive to sync.");
  const result = await (
    await request(location, {
      method: "PUT",
      headers: {
        "Content-Type": meta.mimeType,
        ...(latest?.etag ? { "If-Match": latest.etag } : {}),
      },
      body,
    })
  ).json();
  if (!result.id || !result.version)
    throw Error("Could not confirm Drive backup.");
  return result;
}

// Keep the link outside the export so opening a downloaded file cannot overwrite a backup.
const jobs = new Map();
export function hasPendingUploads() {
  return [...jobs.values()].some(
    (state) => state.busy || (connected() && state.next && !state.error),
  );
}
const key = (id) => "wavescan-drive-" + id;
export function job(id) {
  if (!jobs.has(id)) {
    let link;
    try {
      link = JSON.parse(localStorage.getItem(key(id)));
    } catch {}
    jobs.set(id, { link });
  }
  return jobs.get(id);
}
function remember(id, link) {
  try {
    if (link) localStorage.setItem(key(id), JSON.stringify(link));
    else localStorage.removeItem(key(id));
  } catch {}
}
export function unlink(id) {
  clearTimeout(job(id).timer);
  jobs.delete(id);
  remember(id, null);
}
export function attach(id, file, updated) {
  unlink(id);
  const link = { file, updated };
  job(id).link = link;
  remember(id, link);
}
export function enqueue(record, refresh, immediate = false) {
  const id = record.id,
    state = job(id);
  if (!state.link) return;
  state.next = record;
  state.error = null;
  clearTimeout(state.timer);
  refresh();
  async function run() {
    if (state.busy || jobs.get(id) !== state || !state.next) return;
    if (!connected()) {
      refresh();
      return;
    }
    state.busy = true;
    try {
      while (state.next && jobs.get(id) === state) {
        const latest = state.next;
        const file = await write(latest, state.link.file);
        if (jobs.get(id) !== state) return;
        if (file.id !== state.link.file.id) state.separate = true;
        state.link = { file, updated: latest.updated };
        remember(id, state.link);
        if (state.next === latest) state.next = null;
      }
    } catch (e) {
      if (jobs.get(id) === state)
        state.error = e?.message || "Sync failed. Retry from Google Drive.";
    } finally {
      state.busy = false;
      refresh();
    }
  }
  state.timer = setTimeout(run, immediate ? 0 : 1200);
}
