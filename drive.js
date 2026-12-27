const scope = "https://www.googleapis.com/auth/drive.appdata";
const api = "https://www.googleapis.com/drive/v3/files";
const upload = "https://www.googleapis.com/upload/drive/v3/files";
const fields = "id,name,version,modifiedTime";
// Public browser client, restricted in Google Cloud to the production origin.
const clientId =
  import.meta.env.VITE_GOOGLE_CLIENT_ID ||
  (location.origin === "https://camscanner-project.vercel.app"
    ? "765996443497-ru8gt72roj0uhumrk0sdkg199frdi4ru.apps.googleusercontent.com"
    : "");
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
  const data = await (await request(url + "?alt=media")).json();
  await check(file);
  return data;
}
async function check(file) {
  const meta = await (
    await request(
      api + "/" + encodeURIComponent(file.id) + "?fields=version,trashed",
    )
  ).json();
  if (meta.trashed || meta.version !== file.version)
    throw Error(
      "Drive has a different version. Your local copy is separate. Open the latest from My scans or start a new backup.",
    );
}
export async function write(record, file) {
  if (file) await check(file);
  const body = JSON.stringify(record);
  const meta = {
    name: record.name + ".wavescan",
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
      },
      body: JSON.stringify(meta),
    },
  );
  const location = start.headers.get("Location");
  if (!location || new URL(location).origin !== "https://www.googleapis.com")
    throw Error("Drive did not return an upload address.");
  const result = await (
    await request(location, {
      method: "PUT",
      headers: { "Content-Type": meta.mimeType },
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
