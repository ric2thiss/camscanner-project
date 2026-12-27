import { Zip, ZipDeflate } from "fflate";
import { processPage } from "./imaging.js";
async function pdf(pages, quality) {
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  for (const page of pages) {
    const c = await processPage(page);
    const blob = await new Promise((resolve) =>
      c.toBlob(resolve, "image/jpeg", quality),
    );
    c.width = 0;
    if (!blob) throw Error("Could not encode this page. Try compact quality.");
    const img = await doc.embedJpg(await blob.arrayBuffer());
    const scale = 842 / Math.max(img.width, img.height),
      width = img.width * scale,
      height = img.height * scale;
    doc.addPage([width, height]).drawImage(img, { x: 0, y: 0, width, height });
  }
  return doc.save();
}
export function openExport({
  modal,
  popup,
  action,
  download,
  baseName,
  index,
  allPages,
  pages,
  selection,
}) {
  const scoped = Boolean(selection);
  const names = pages.map(
    (page) => "document-" + (allPages.indexOf(page) + 1) + ".pdf",
  );
  popup(scoped ? "Export selected pages" : "Export pages");
  if (scoped)
    modal.append(
      Object.assign(document.createElement("p"), {
        textContent: "Selected pages · " + selection,
      }),
    );
  const quality = document.createElement("select");
  quality.setAttribute("aria-label", "Image quality");
  quality.add(new Option("High quality", "0.92"));
  quality.add(new Option("Compact · smaller file", "0.62"));
  modal.append(quality);
  function option(label, type) {
    action(
      modal,
      label,
      async () => {
        const q = Number(quality.value),
          base = baseName + (scoped ? "-selected" : ""),
          selected = index;
        const status = document.createElement("p");
        popup("Export");
        modal.append(status);
        status.textContent = "Preparing PDF…";
        let blob, name;
        if (type === "zip" || type === "files") {
          const downloads = [],
            parts = [];
          const zip =
            type === "zip"
              ? new Zip((error, data) => {
                  if (error) throw error;
                  parts.push(new Blob([data]));
                })
              : null;
          for (let i = 0; i < pages.length; i++) {
            if (!modal.open || !status.isConnected) return;
            status.textContent =
              "Preparing page " + (i + 1) + " of " + pages.length;
            const data = await pdf([pages[i]], q);
            if (zip) {
              const entry = new ZipDeflate(names[i], { level: 1 });
              zip.add(entry);
              entry.push(data, true);
            } else
              downloads.push([
                new Blob([data], { type: "application/pdf" }),
                names[i],
              ]);
          }
          if (!modal.open || !status.isConnected) return;
          if (type === "files") {
            status.textContent =
              "Download each PDF below. If your browser blocks multiple downloads, use the individual buttons.";
            if (downloads.length > 1)
              action(
                modal,
                "Download all PDFs",
                () => {
                  for (const [file, label] of downloads) download(file, label);
                },
                "primary",
              );
            for (const [file, label] of downloads)
              action(
                modal,
                "Download " + label,
                () => download(file, label),
                "outline",
              );
            return;
          }
          zip.end();
          blob = new Blob(parts, { type: "application/zip" });
          name = base + ".zip";
        } else {
          blob = new Blob(
            [await pdf(type === "one" ? [pages[selected]] : pages, q)],
            { type: "application/pdf" },
          );
          name =
            type === "one"
              ? "document-" + (selected + 1) + ".pdf"
              : base + ".pdf";
        }
        if (!status.isConnected || !modal.open) return;
        status.textContent =
          "Ready · " + (blob.size / 1048576).toFixed(2) + " MB";
        action(
          modal,
          "Download " + name,
          () => {
            download(blob, name);
            modal.close();
          },
          "primary",
        );
      },
      type === "all" ? "primary" : "outline",
    );
  }
  option(scoped ? "Selected pages in one PDF" : "All pages in one PDF", "all");
  if (!scoped) option("Page " + (index + 1) + " only · PDF", "one");
  option("Individual PDF files", "files");
  option("Separate PDFs · ZIP", "zip");
}
