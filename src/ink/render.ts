import getStroke from "perfect-freehand";
import { getFile } from "../lib/files.ts";
import { boxOf, outline, overlaps } from "./geometry.ts";
import { outlineInto, trace } from "./nib.ts";
import type { Box, El, PageData, Stroke } from "./types.ts";

export const FONT = `"Atkinson Hyperlegible Next Variable", system-ui, sans-serif`;
export const LINE = 1.35;

// Paper

const RULE = "#c9d8ea", MARGIN = "#f0b4b4", LABEL = "#7d8ba3";
export const TINTS = ["#ffffff", "#fbf5e3", "#eaf3fb", "#eaf5ec"];
export function drawPaper(ctx: CanvasRenderingContext2D, page: Pick<PageData, "w" | "h" | "paper" | "tint" | "file">, scale: number) {
  const { w, h, paper } = page;
  ctx.fillStyle = page.tint ?? "#fff";
  ctx.fillRect(0, 0, w, h);
  if (page.file || paper === "blank") return;
  const hair = Math.max(1 / scale, 0.8);
  const lines = (color: string, width: number, list: number[][]) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (const [x1, y1, x2, y2] of list) { ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); }
    ctx.stroke();
  };
  const rows = (from: number, to: number, gap: number, x1 = 0, x2 = w) => {
    const out: number[][] = [];
    for (let y = from; y < to; y += gap) out.push([x1, y, x2, y]);
    return out;
  };
  const label = (text: string, x: number, y: number, size = 15) => {
    ctx.fillStyle = LABEL;
    ctx.font = `600 ${size}px ${FONT}`;
    ctx.textBaseline = "alphabetic";
    ctx.fillText(text, x, y);
  };
  // Grids are too fine to see when zoomed far out, and slow to draw.
  const fine = scale > 0.12;
  switch (paper) {
    case "ruled":
      lines(RULE, hair, rows(96, h - 30, 32));
      lines(MARGIN, hair, [[84, 0, 84, h]]);
      break;
    case "narrow":
      lines(RULE, hair, rows(80, h - 24, 24));
      lines(MARGIN, hair, [[84, 0, 84, h]]);
      break;
    case "cornell":
      // Cue column on the left, summary at the bottom.
      lines(RULE, hair, rows(96, h - 30, 32));
      lines(MARGIN, 1.5, [[224, 64, 224, 896], [0, 64, w, 64], [0, 896, w, 896]]);
      break;
    case "grid": {
      if (!fine) break;
      const across = rows(21.5, h, 24);
      for (let x = 21; x < w; x += 24) across.push([x, 0, x, h]);
      lines("#d6e3ee", hair, across);
      break;
    }
    case "dots":
      if (!fine) break;
      ctx.fillStyle = "#b3c3d4";
      for (let x = 21; x < w; x += 24) for (let y = 21.5; y < h; y += 24) ctx.fillRect(x - 1, y - 1, 2, 2);
      break;
    case "iso": {
      if (!fine) break;
      const g = 26, k = Math.tan(Math.PI / 6), list: number[][] = [];
      for (let x = w % (g * 2) / 2; x < w; x += g) list.push([x, 0, x, h]);
      for (let y = -w * k; y < h + w * k; y += g * k * 2) list.push([0, y, w, y + w * k], [0, y, w, y - w * k]);
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
      lines("#d6e3ee", hair, list);
      ctx.restore();
      break;
    }
    case "music":
      for (let y = 100; y + 48 < h - 40; y += 104) lines("#8f9bb0", hair, [...rows(y, y + 49, 12, 48, w - 48), [48, y, 48, y + 48], [w - 48, y, w - 48, y + 48]]);
      break;
    case "todo":
      lines(RULE, hair, rows(136, h - 30, 40, 48, w - 48));
      label("To do", 48, 76, 24);
      ctx.strokeStyle = "#8f9bb0";
      ctx.lineWidth = 1.4;
      for (let y = 136; y < h - 30; y += 40) ctx.strokeRect(50, y - 27, 18, 18);
      break;
    case "day": {
      label("Day plan", 48, 76, 24);
      label("Top three", 470, 122);
      label("Notes", 470, 330);
      for (let i = 0; i < 17; i++) label(`${6 + i}:00`, 48, 122 + i * 58);
      lines(RULE, hair, [...rows(132, h - 40, 58, 48, 430), ...rows(164, 290, 42, 470, w - 48), ...rows(372, h - 40, 34, 470, w - 48)]);
      lines(MARGIN, 1.5, [[108, 104, 108, h - 60]]);
      break;
    }
    case "week": {
      label("Week of", 48, 76, 24);
      const cw = (w - 96) / 2, ch = (h - 150) / 4;
      ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "Notes"].forEach((d, i) => {
        const x = 48 + (i % 2) * cw, y = 104 + Math.floor(i / 2) * ch;
        label(d, x + 12, y + 26);
        lines(RULE, hair, rows(y + 66, y + ch - 12, 32, x + 12, x + cw - 12));
        ctx.strokeStyle = "#a9b7cb";
        ctx.lineWidth = 1.4;
        ctx.strokeRect(x, y, cw, ch);
      });
    }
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

const grains = new Map<string, CanvasPattern>();
/** Graphite catches on the paper's grain, so a pencil line is speckled rather than solid. */
function grain(ctx: CanvasRenderingContext2D, color: string): CanvasPattern | string {
  let p = grains.get(color);
  if (!p) {
    const t = document.createElement("canvas"), n = (t.width = t.height = 128), x = t.getContext("2d")!;
    x.fillStyle = color;
    x.fillRect(0, 0, n, n);
    const px = x.getImageData(0, 0, n, n);
    let seed = 7;
    for (let i = 3; i < px.data.length; i += 4) {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      const v = seed / 2147483648;
      px.data[i] = v < 0.22 ? 40 : 130 + v * 125;
    }
    x.putImageData(px, 0, 0);
    p = ctx.createPattern(t, "repeat")!;
    p.setTransform(new DOMMatrix().scale(0.55));
    if (grains.size > 40) grains.clear();
    grains.set(color, p);
  }
  return p;
}
export function fillStroke(ctx: CanvasRenderingContext2D, e: Pick<Stroke, "tool" | "nib" | "c" | "p">, path: Path2D) {
  ctx.fillStyle = e.nib === "pencil" ? grain(ctx, e.c) : e.c;
  ctx.fill(path);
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

export type DrawOpts = { space: string; onReady: () => void; lifted?: ReadonlySet<string>; noTape?: boolean };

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
      fillStroke(ctx, e, path);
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
      if (o.noTape) break;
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
export async function pageToCanvas(space: string, page: PageData, els: { id: string; data: El }[], scale: number, region?: Box, noTape = false) {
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
  drawPage(ctx, page, els, scale, { space, onReady: () => {}, noTape }, backdrop);
  return c;
}
