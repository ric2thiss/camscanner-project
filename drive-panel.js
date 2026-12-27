import * as drive from "./drive.js";
export function createDrivePanel({
  $,
  modal,
  popup,
  action,
  notify,
  persist,
  openRecord,
  getProject,
  getCheckpoint,
  makeArchive,
}) {
  function driveText(state) {
    if (!state.link) return "Off";
    if (state.error) return "Sync paused";
    if (!drive.connected()) return "Reconnect Drive";
    return state.next || state.busy ? "Syncing…" : "Drive synced";
  }
  function refreshDrive() {
    const state = drive.job(getProject().id);
    if (state.separate) {
      state.separate = false;
      notify(
        "Another device edited this project. Autosave continues in a separate Drive copy.",
      );
    }
    const b = $("driveStatus");
    b.hidden = !state.link;
    b.textContent = driveText(state);
    b.classList.toggle("failed", !!state.error);
    const info = $("driveInfo");
    if (info && info.dataset.id === String(getProject().id)) {
      const copy = state.link?.file?.appProperties?.waveCopy;
      info.textContent =
        state.error ||
        driveText(state) + (copy ? " · Separate copy " + copy : "");
    }
  }
  function syncNow() {
    const record = makeArchive();
    record.updated = getProject().updated;
    drive.enqueue(record, refreshDrive, true);
  }
  window.addEventListener("online", () => {
    if (drive.job(getProject().id).next && drive.connected()) syncNow();
  });
  $("driveStatus").onclick = () => drivePanel(true);
  $("driveLibrary").onclick = () => drivePanel(false);
  async function drivePanel(editing) {
    popup("Google Drive");
    const note = (text) => {
      const p = document.createElement("p");
      p.textContent = text;
      modal.append(p);
      return p;
    };
    const info = note("");
    info.setAttribute("role", "status");
    const active = () => modal.open && info.isConnected;
    const state = drive.job(getProject().id);
    if (editing) {
      info.id = "driveInfo";
      info.dataset.id = getProject().id;
      note(
        "Autosave includes original scans and up to 40 history steps, including deleted pages. Wait for “Drive synced” before switching devices.",
      );
      if (state.link)
        action(
          modal,
          "Stop Drive autosave",
          () => {
            drive.unlink(getProject().id);
            refreshDrive();
            modal.close();
            notify("Autosave stopped. Your Drive backup was kept.");
          },
          "outline",
        );
    } else {
      note(
        "Open a backup to continue editing. Sign in with the same Google account on each device. Backups are in WaveScan’s private Drive folder.",
      );
    }
    if (!drive.configured) {
      info.textContent =
        "Google Drive is not configured for this site yet. Local autosave is available.";
      action(
        modal,
        editing ? "Save options" : "Back to My scans",
        () => (editing ? $("save").click() : modal.close()),
        "primary",
      );
      return;
    }
    if (!drive.connected()) {
      info.textContent = "Preparing Google sign-in…";
      try {
        await drive.prepare();
      } catch (e) {
        info.textContent = e.message;
        return;
      }
      if (!active()) return;
      info.textContent =
        state.link && editing
          ? "Reconnect to resume autosave."
          : "Only WaveScan’s own Drive data is requested.";
      const connect = action(
        modal,
        "Connect Google Drive",
        async () => {
          connect.disabled = true;
          try {
            await drive.connect();
            if (!active()) return;
            if (editing && state.link && state.next) syncNow();
            refreshDrive();
            drivePanel(editing);
          } catch (e) {
            info.textContent = e.message;
            connect.disabled = false;
          }
        },
        "primary",
      );
      return;
    }
    if (editing) {
      refreshDrive();
      if (state.link) {
        action(modal, "Sync now", syncNow, "primary");
      } else {
        const enable = action(
          modal,
          "Enable Drive autosave",
          async () => {
            enable.disabled = true;
            const owner = getProject();
            const currentVersion = getCheckpoint();
            info.textContent = "Creating backup…";
            try {
              if (!owner.updated) await persist();
              if (!active() || getProject() !== owner) return;
              const file = await drive.write(makeArchive());
              drive.attach(owner.id, file, owner.updated);
              if (getProject() === owner && currentVersion !== getCheckpoint())
                syncNow();
              refreshDrive();
              if (active()) drivePanel(true);
            } catch (e) {
              info.textContent = e.message;
              enable.disabled = false;
            }
          },
          "primary",
        );
      }
    } else {
      info.textContent = "Loading backups…";
      try {
        const files = await drive.list();
        if (!active()) return;
        info.textContent = files.length
          ? "Choose a project to open with Drive autosave on."
          : "No backups yet. In a project, choose Save and then Google Drive autosave.";
        for (const file of files) {
          const label =
            file.name.replace(/\.wavescan$/, "") +
            " · " +
            new Date(file.modifiedTime).toLocaleString();
          const open = action(
            modal,
            label,
            async () => {
              open.disabled = true;
              info.textContent = "Opening backup…";
              try {
                const record = await drive.read(file);
                if (!active()) return;
                if (!record.timeline) throw Error("Invalid WaveScan backup.");
                await openRecord(record, file);
              } catch (e) {
                info.textContent = e.message;
                open.disabled = false;
              }
            },
            "outline drive-file",
          );
        }
      } catch (e) {
        info.textContent = e.message;
      }
    }
    action(modal, "Disconnect this session", () => {
      drive.disconnect();
      refreshDrive();
      modal.close();
    });
  }
  return { refreshDrive, drivePanel };
}
