import type { Rec } from "../../shared/protocol.ts";
import { pageToCanvas } from "../ink/render.ts";
import type { El, PageData } from "../ink/types.ts";

/** Flattens pages to a PDF for printing or handing in. */
export async function exportPdf(space: string, pages: { page: PageData; els: Rec<El>[] }[], onPage?: (n: number) => void) {
  const { PDFDocument } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  for (const [i, { page, els }] of pages.entries()) {
    onPage?.(i + 1);
    const canvas = await pageToCanvas(space, page, els, 2);
    const blob = await new Promise<Blob>((ok) => canvas.toBlob((b) => ok(b!), "image/jpeg", 0.9));
    const img = await pdf.embedJpg(await blob.arrayBuffer());
    const k = 595.28 / page.w;
    pdf.addPage([page.w * k, page.h * k]).drawImage(img, { x: 0, y: 0, width: page.w * k, height: page.h * k });
  }
  return new Blob([(await pdf.save()) as BlobPart], { type: "application/pdf" });
}

export function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "notes";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}
