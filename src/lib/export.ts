import type { Rec } from "../../shared/protocol.ts";
import { pageToCanvas } from "../ink/render.ts";
import type { El, PageData } from "../ink/types.ts";

export type PdfPage = { page: PageData; els: Rec<El>[] };
export type PdfLook = {
  /** Leave out ruled lines and paper colour, for printing. */
  plain?: boolean;
  /** Take tape off, so what it covers can be read. */
  noTape?: boolean;
};

/** Flattens pages to a PDF. `onPage` runs before each page and may throw to stop early. */
export async function exportPdf(space: string, pages: PdfPage[], look: PdfLook = {}, onPage?: (n: number) => void) {
  const { PDFDocument } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  for (const [i, { page, els }] of pages.entries()) {
    onPage?.(i + 1);
    const canvas = await pageToCanvas(space, look.plain ? { ...page, paper: "blank", tint: undefined } : page, els, 2, undefined, look.noTape);
    const blob = await new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("This device ran out of memory making the PDF. Try fewer pages."))), "image/jpeg", 0.9));
    canvas.width = canvas.height = 0; // iPads hold on to canvas memory until told otherwise
    const img = await pdf.embedJpg(await blob.arrayBuffer());
    const k = 595.28 / page.w;
    pdf.addPage([page.w * k, page.h * k]).drawImage(img, { x: 0, y: 0, width: page.w * k, height: page.h * k });
  }
  return new Blob([(await pdf.save()) as BlobPart], { type: "application/pdf" });
}

export const fileName = (name: string) => name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "notes";
export function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = fileName(name);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}
