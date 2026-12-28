import * as pdfjs from "pdfjs-dist";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { getFile } from "./files.ts";

pdfjs.GlobalWorkerOptions.workerSrc = worker;

const PAGE_W = 794;
type Doc = Awaited<ReturnType<typeof pdfjs.getDocument>["promise"]>;

/** Page sizes, scaled to one width so slides and handouts sit together, plus their text. */
export async function readPdf(file: Blob) {
  let doc: Doc;
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  } catch (e: any) {
    throw new Error(e?.name === "PasswordException"
      ? "That PDF is locked with a password. Save an unlocked copy and import that."
      : "That file couldn't be read as a PDF. Try opening and re-saving it first.");
  }
  const out: { w: number; h: number; text: string }[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i);
    const v = p.getViewport({ scale: 1 });
    const text = (await p.getTextContent()).items.map((t) => ("str" in t ? t.str : "")).join(" ");
    out.push({ w: PAGE_W, h: Math.round((v.height / v.width) * PAGE_W), text: text.replace(/\s+/g, " ").trim().slice(0, 6000) });
    p.cleanup();
  }
  void doc.loadingTask.destroy();
  return out;
}

const docs = new Map<string, Promise<Doc | null>>();
const openDoc = (space: string, file: string) => {
  let d = docs.get(file);
  if (!d) {
    d = getFile(space, file).then(async (b) =>
      b ? pdfjs.getDocument({ data: new Uint8Array(await b.arrayBuffer()) }).promise : null);
    docs.set(file, d);
    void d.then((v) => v ?? setTimeout(() => docs.delete(file), 5000), () => docs.delete(file));
  }
  return d;
};

const LIMIT = 14;
const bitmaps = new Map<string, HTMLCanvasElement>();
const pending = new Map<string, Promise<HTMLCanvasElement | null>>();
const key = (file: string, page: number, scale: number) => `${file}:${page}:${scale}`;

export function pdfBitmap(space: string, file: string, pageNo: number, scale: number) {
  const k = key(file, pageNo, scale);
  const hit = bitmaps.get(k);
  if (hit) {
    bitmaps.delete(k);
    bitmaps.set(k, hit);
    return Promise.resolve(hit);
  }
  let p = pending.get(k);
  if (!p) {
    p = (async () => {
      const doc = await openDoc(space, file);
      if (!doc) return null;
      const page = await doc.getPage(pageNo);
      const viewport = page.getViewport({ scale: (PAGE_W / page.getViewport({ scale: 1 }).width) * scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport }).promise;
      bitmaps.set(k, canvas);
      if (bitmaps.size > LIMIT) bitmaps.delete(bitmaps.keys().next().value!);
      return canvas;
    })().finally(() => pending.delete(k));
    pending.set(k, p);
  }
  return p;
}

const SCALES = [0.25, 1, 2, 3];
/** The sharpest copy ready now. Asks for the right size and calls back when it arrives. */
export function backdrop(space: string, file: string, pageNo: number, scale: number, onReady: () => void) {
  const want = SCALES.find((s) => s >= scale * 0.95) ?? 3;
  const exact = bitmaps.get(key(file, pageNo, want));
  if (exact) return exact;
  if (!pending.has(key(file, pageNo, want)))
    void pdfBitmap(space, file, pageNo, want).then((b) => (b ? onReady() : setTimeout(onReady, 5200)), () => {});
  for (const s of [...SCALES].reverse()) {
    const near = bitmaps.get(key(file, pageNo, s));
    if (near) return near;
  }
  return null;
}
