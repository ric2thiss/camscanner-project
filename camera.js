import { detect, edgeCurve } from "./scanner.js";
import { canvas } from "./imaging.js";
export function createCamera({
  modal,
  popup,
  action,
  paint,
  add,
  pickImages,
  adjustCorners,
  current,
  pageCount,
}) {
  let stream;
  function stopCamera() {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
  }
  modal.addEventListener("close", () => {
    if (!modal.open) stopCamera();
  });
  window.addEventListener("pagehide", stopCamera);
  return async function camera(startBook = false) {
    popup("Camera");
    const v = document.createElement("video");
    v.playsInline = true;
    v.muted = true;
    v.autoplay = true;
    const frame = document.createElement("div"),
      hint = document.createElement("p");
    frame.style.cssText =
      "position:relative;width:fit-content;max-width:100%;margin:auto";
    v.style.cssText = "display:block;max-width:100%;width:auto";
    const overlay = canvas(1, 1);
    overlay.style.cssText =
      "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
    frame.append(v, overlay);
    const options = document.createElement("div");
    options.className = "capture-options";
    function option(label, checked) {
      const wrap = document.createElement("label"),
        input = document.createElement("input");
      input.type = "checkbox";
      input.checked = checked;
      wrap.append(input, label);
      options.append(wrap);
      return input;
    }
    const auto = option("Auto capture", true),
      book = option("Book mode", startBook),
      batch = option("Multiple pages", false);
    const instructions = document.createElement("p");
    instructions.hidden = !startBook;
    instructions.textContent =
      "Frame both pages side by side with the spine vertical. Each scan adds two pages.";
    book.onchange = () => {
      instructions.hidden = !book.checked;
      reset();
    };
    const progress = document.createElement("progress");
    progress.max = 1000;
    modal.append(frame, options, instructions, hint, progress);
    let anchor,
      started,
      lastTime = -1,
      lastTick = 0,
      waiting = false,
      absentSince = 0;
    function reset() {
      anchor = null;
      progress.value = 0;
    }
    auto.onchange = batch.onchange = reset;
    let reviewing = false;
    async function capture(automatic = false) {
      if (
        reviewing ||
        waiting ||
        !modal.open ||
        !v.isConnected ||
        v.readyState < 2 ||
        !v.videoWidth
      )
        return;
      if (automatic && !anchor) return;
      reviewing = true;
      let found;
      try {
        found = await add(
          v,
          v.videoWidth,
          v.videoHeight,
          automatic ? anchor : undefined,
          book.checked,
        );
      } catch {
        reset();
        auto.checked = false;
        hint.textContent =
          "Could not capture this page. Try again or import a photo.";
        return;
      } finally {
        reviewing = false;
      }
      reset();
      if (found === null) {
        auto.checked = false;
        hint.textContent = "Split cancelled. Capture again when ready.";
        return;
      }
      shoot.disabled = true;
      if (!found && !automatic) {
        modal.close();
        return adjustCorners(current());
      }
      if (!found) {
        hint.textContent = "Page moved. Hold still to try again.";
        return;
      }
      if (!batch.checked) {
        modal.close();
        return;
      }
      waiting = true;
      absentSince = 0;
      hint.textContent = book.checked
        ? "Two pages saved. Move the book out of frame before the next spread."
        : "Page saved. Remove it before adding the next page.";
      done.textContent = "Done (" + pageCount() + " pages)";
    }
    function track() {
      try {
        trackFrame();
      } catch {
        reset();
        auto.checked = false;
        shoot.disabled = false;
        hint.textContent =
          "Edge tracking stopped. Capture manually or reopen the camera.";
      }
    }
    function trackFrame() {
      if (!v.isConnected || !modal.open || !stream) return;
      if (reviewing) {
        setTimeout(track, 135);
        return;
      }
      if (document.hidden || v.readyState < 2 || v.paused) {
        reset();
        shoot.disabled = true;
      } else if (v.currentTime !== lastTime) {
        const now = performance.now();
        lastTime = v.currentTime;
        if (now - lastTick > 550) {
          reset();
          absentSince = 0;
        }
        lastTick = now;
        const shape = { book: book.checked };
        const edges = detect(v, shape);
        overlay.width = v.videoWidth;
        overlay.height = v.videoHeight;
        if (edges) {
          const pen = overlay.getContext("2d");
          pen.beginPath();
          edges.forEach(([x, y], i) => {
            pen.lineTo(x, y);
            if (!shape.edgePoints) return;
            const [u, v] = edges[(i + 1) % 4],
              curve = edgeCurve(shape.edgePoints[i]);
            for (let k = 1; k < 48; k++) {
              const t = k / 48,
                d = curve(t);
              pen.lineTo(
                x + (u - x) * t - (v - y) * d,
                y + (v - y) * t + (u - x) * d,
              );
            }
          });
          pen.closePath();
          pen.strokeStyle = "#00edac";
          pen.lineWidth = overlay.width / 115;
          pen.fillStyle = "#00edac22";
          pen.fill();
          pen.stroke();
        }
        shoot.disabled = waiting;
        if (waiting) {
          if (edges) absentSince = 0;
          else if (!absentSince) absentSince = now;
          else if (now - absentSince >= 650) {
            waiting = false;
            absentSince = 0;
            hint.textContent = "Ready for the next page";
          }
        } else if (!edges) {
          reset();
          hint.textContent = book.checked
            ? "Frame both pages and tap Capture page to split the spread."
            : batch.checked
              ? "Ready for the next page · Tap Capture page to set corners manually."
              : "No edges detected. Tap Capture page to set corners manually.";
        } else {
          if (
            !anchor ||
            edges.some(
              ([x, y], i) =>
                Math.hypot(x - anchor[i][0], y - anchor[i][1]) >
                0.015 * Math.min(v.videoWidth, v.videoHeight),
            )
          ) {
            anchor = edges;
            started = now;
          }
          hint.textContent = auto.checked
            ? "Edges detected · Hold steady"
            : "Edges detected · Tap Capture page";
          progress.value = auto.checked ? now - started : 0;
          if (progress.value >= progress.max)
            capture(true).catch(() => {
              hint.textContent = "Could not open the captured page. Try again.";
            });
        }
      }
      setTimeout(track, 135);
    }
    const shoot = action(modal, "Capture page", capture, "primary", "camera");
    shoot.disabled = true;
    const done = action(modal, "Done", () => modal.close(), "outline");
    paint();
    try {
      const feed = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 3840 },
          height: { ideal: 2160 },
        },
      });
      if (!v.isConnected || !modal.open) {
        feed.getTracks().forEach((t) => t.stop());
        return;
      }
      stream = feed;
      v.srcObject = feed;
      await v.play();
      track();
    } catch (error) {
      if (!v.isConnected || !modal.open) return;
      stopCamera();
      popup("Camera unavailable");
      const reason = {
        NotAllowedError:
          "Allow camera access in your browser settings, or choose a photo.",
        NotFoundError:
          "No camera was found. Connect a camera or choose a photo.",
        NotReadableError: "Close other apps using the camera and try again.",
      };
      modal.append(
        reason[error.name] ||
          "Open WaveScan over HTTPS and allow camera access, or choose a photo.",
      );
      action(
        modal,
        "Take or choose photo",
        () => {
          modal.close();
          pickImages(book.checked);
        },
        "primary",
      );
    }
  };
}
