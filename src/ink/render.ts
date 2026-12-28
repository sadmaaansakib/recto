import getStroke from "perfect-freehand";
import { getFile } from "../lib/files.ts";
import { boxOf, outline, overlaps } from "./geometry.ts";
import { outlineInto, trace } from "./nib.ts";
import type { Box, El, PageData, Stroke } from "./types.ts";

export const FONT = `"Atkinson Hyperlegible Next Variable", system-ui, sans-serif`;
export const LINE = 1.35;

// Paper

const RULE = "#c9d8ea", MARGIN = "#f0b4b4";
export function drawPaper(ctx: CanvasRenderingContext2D, page: PageData, scale: number) {
  const { w, h, paper } = page;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  if (page.file || paper === "blank") return;
  const px = 1 / scale;
  ctx.lineWidth = Math.max(px, 0.8);
  ctx.strokeStyle = RULE;
  ctx.beginPath();
  if (paper === "ruled" || paper === "cornell") {
    for (let y = 96; y < h - 30; y += 32) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
  } else if (paper === "grid") {
    // Too fine to see when zoomed far out, and slow to draw.
    if (scale > 0.25) {
      for (let x = 21; x < w; x += 24) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
      for (let y = 21.5; y < h; y += 24) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
    }
    ctx.strokeStyle = "#d6e3ee";
  } else if (paper === "dots" && scale > 0.3) {
    ctx.fillStyle = "#b3c3d4";
    for (let x = 21; x < w; x += 24) for (let y = 21.5; y < h; y += 24) ctx.fillRect(x - 1, y - 1, 2, 2);
  }
  ctx.stroke();
  if (paper === "ruled") {
    ctx.strokeStyle = MARGIN;
    ctx.beginPath(); ctx.moveTo(84, 0); ctx.lineTo(84, h); ctx.stroke();
  }
  if (paper === "cornell") {
    // Cue column on the left, summary at the bottom.
    ctx.strokeStyle = MARGIN;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(224, 64); ctx.lineTo(224, 896);
    ctx.moveTo(0, 64); ctx.lineTo(w, 64);
    ctx.moveTo(0, 896); ctx.lineTo(w, 896);
    ctx.stroke();
  }
}

// Ink

const paths = new WeakMap<Stroke, Path2D>();
export function strokePath(e: Pick<Stroke, "tool" | "nib" | "w" | "p">, done = true): Path2D {
  if (e.nib) {
    const path = new Path2D();
    outlineInto(path, trace(e.p, e.w, e.nib));
    return path;
  }
  const pts: [number, number, number][] = [];
  for (let i = 0; i < e.p.length; i += 3) pts.push([e.p[i], e.p[i + 1], e.p[i + 2]]);
  const marker = e.tool === "marker";
  const o = getStroke(pts, {
    size: e.w, thinning: marker ? 0 : 0.55, smoothing: 0.5, streamline: 0.35,
    simulatePressure: false, last: done,
    start: { cap: true }, end: { cap: true },
  });
  const path = new Path2D();
  if (!o.length) return path;
  path.moveTo(o[0][0], o[0][1]);
  for (let i = 0; i < o.length; i++) {
    const [x0, y0] = o[i], [x1, y1] = o[(i + 1) % o.length];
    path.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
  }
  path.closePath();
  return path;
}

export function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/(?<=\s)/)) {
      if (line && ctx.measureText((line + word).trimEnd()).width > width) {
        lines.push(line);
        line = word;
      } else line += word;
    }
    lines.push(line);
  }
  return lines;
}

const images = new Map<string, ImageBitmap | "loading" | "missing">();
export function image(space: string, file: string, onReady: () => void): ImageBitmap | null {
  const hit = images.get(file);
  if (hit && typeof hit !== "string") return hit;
  if (!hit) {
    images.set(file, "loading");
    void getFile(space, file).then(async (b) => {
      images.set(file, b ? await createImageBitmap(b) : "missing");
      if (b) onReady();
      // A friend's upload may still be on its way.
      else setTimeout(() => { images.delete(file); onReady(); }, 5000);
    }).catch(() => images.set(file, "missing"));
  }
  return null;
}

export type DrawOpts = { space: string; onReady: () => void; lifted?: ReadonlySet<string>; solidTape?: boolean };

export function drawEl(ctx: CanvasRenderingContext2D, e: El, o: DrawOpts, id = "") {
  ctx.save();
  switch (e.t) {
    case "stroke": {
      let path = paths.get(e);
      if (!path) paths.set(e, (path = strokePath(e)));
      if (e.tool === "marker") {
        ctx.globalCompositeOperation = "multiply";
        ctx.globalAlpha = 0.75;
      }
      ctx.fillStyle = e.c;
      ctx.fill(path);
      break;
    }
    case "shape": {
      ctx.strokeStyle = e.c;
      ctx.lineWidth = e.w * 0.75;
      ctx.lineJoin = ctx.lineCap = "round";
      ctx.beginPath();
      if (e.s === "oval") {
        const [x1, y1, x2, y2] = e.p;
        ctx.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2, 0, 0, Math.PI * 2);
      } else for (const line of outline(e)) line.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (e.s === "dash") ctx.setLineDash([e.w * 2.6, e.w * 2.4]);
      ctx.stroke();
      break;
    }
    case "text": {
      ctx.font = `${e.size}px ${FONT}`;
      ctx.fillStyle = e.c;
      ctx.textBaseline = "alphabetic";
      wrap(ctx, e.text, e.w).forEach((l, i) => ctx.fillText(l.trimEnd(), e.x, e.y + e.size * LINE * i + e.size * 1.02));
      break;
    }
    case "image": {
      const img = image(o.space, e.file, o.onReady);
      if (img) ctx.drawImage(img, e.x, e.y, e.w, e.h);
      else {
        ctx.fillStyle = "#eef1f0";
        ctx.fillRect(e.x, e.y, e.w, e.h);
      }
      break;
    }
    case "tape": {
      const up = o.lifted?.has(id);
      ctx.globalAlpha = up ? 0.18 : 1;
      ctx.fillStyle = e.c;
      ctx.fillRect(e.x, e.y, e.w, e.h);
      if (!up) {
        ctx.globalAlpha = 0.22;
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.rect(e.x, e.y, e.w, e.h);
        ctx.clip();
        ctx.beginPath();
        for (let x = e.x - e.h; x < e.x + e.w; x += 16) { ctx.moveTo(x, e.y + e.h); ctx.lineTo(x + e.h, e.y); }
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

/** Draws a page at the context's current transform, in page units. */
export function drawPage(
  ctx: CanvasRenderingContext2D, page: PageData, els: { id: string; data: El }[], scale: number, o: DrawOpts,
  backdrop?: CanvasImageSource | null, clip?: Box, hidden?: ReadonlySet<string>,
) {
  drawPaper(ctx, page, scale);
  if (backdrop) ctx.drawImage(backdrop, 0, 0, page.w, page.h);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, page.w, page.h);
  ctx.clip();
  // Tape hides whatever is under it, including ink added later.
  for (const pass of [false, true])
    for (const { id, data } of els)
      if ((data.t === "tape") === pass && !hidden?.has(id) && (!clip || overlaps(boxOf(data), clip))) drawEl(ctx, data, o, id);
  ctx.restore();
}

/** Renders a page to its own canvas and waits for PDFs and pictures, for export and cut-outs. */
export async function pageToCanvas(space: string, page: PageData, els: { id: string; data: El }[], scale: number, region?: Box) {
  const { pdfBitmap } = await import("../lib/pdf.ts");
  const box = region ?? { x: 0, y: 0, w: page.w, h: page.h };
  const c = document.createElement("canvas");
  c.width = Math.round(box.w * scale);
  c.height = Math.round(box.h * scale);
  const ctx = c.getContext("2d")!;
  const backdrop = page.file && page.pdfPage ? await pdfBitmap(space, page.file, page.pdfPage, scale) : null;
  await Promise.all(els.map(({ data }) => {
    if (data.t !== "image" || image(space, data.file, () => {})) return;
    return new Promise<void>((done) => {
      const until = Date.now() + 6000;
      const poll = () => (image(space, data.file, () => {}) || Date.now() > until ? done() : void setTimeout(poll, 60));
      poll();
    });
  }));
  ctx.scale(scale, scale);
  ctx.translate(-box.x, -box.y);
  drawPage(ctx, page, els, scale, { space, onReady: () => {} }, backdrop);
  return c;
}
