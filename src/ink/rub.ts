import { boxOf, contains, outline, segDist } from "./geometry.ts";
import type { El, Shape, Stroke } from "./types.ts";

/** Points no further apart than `gap`, so a cut lands where the eraser was and not at the nearest sample. */
function dense(p: number[], gap: number): number[] {
  const out = p.slice(0, 3);
  for (let i = 3; i < p.length; i += 3) {
    const n = Math.ceil(Math.hypot(p[i] - p[i - 3], p[i + 1] - p[i - 2]) / gap);
    for (let j = 1; j <= n; j++) for (let k = 0; k < 3; k++) out.push(p[i - 3 + k] + ((p[i + k] - p[i - 3 + k]) * j) / n);
  }
  return out;
}

/** What is left of a line after rubbing out a circle. Returns the same array when nothing was touched. */
export function rubLine(p: number[], w: number, x: number, y: number, r: number): number[][] {
  const reach = r + w / 4;
  let touched = p.length === 3 && Math.hypot(p[0] - x, p[1] - y) <= reach;
  for (let i = 3; i < p.length && !touched; i += 3) touched = segDist(x, y, p[i - 3], p[i - 2], p[i], p[i + 1]) <= reach;
  if (!touched) return [p];
  const q = dense(p, Math.min(1.5, r / 2)), out: number[][] = [];
  let run: number[] = [];
  const keep = () => { if (run.length >= 6) out.push(run.map((v) => Math.round(v * 100) / 100)); run = []; };
  for (let i = 0; i < q.length; i += 3) {
    if (Math.hypot(q[i] - x, q[i + 1] - y) <= reach) keep();
    else run.push(q[i], q[i + 1], q[i + 2]);
  }
  keep();
  return out;
}

/** A drawn shape as plain pen lines, so part of it can be rubbed out. */
export const asStrokes = (e: Stroke | Shape): Stroke[] =>
  e.t === "stroke" ? [e] : outline(e).map((l) => ({ t: "stroke", tool: "pen", nib: "ball", c: e.c, w: e.w * 0.75, z: e.z, p: l.flatMap(([x, y]) => [x, y, 0.5]) }));

/**
 * True for a scribble: back and forth over the same span several times. Letters
 * such as "www" move along as they go, so they are not one.
 */
export function isScribble(p: number[]): boolean {
  const n = p.length / 3;
  if (n < 12) return false;
  let mx = 0, my = 0;
  for (let i = 0; i < p.length; i += 3) { mx += p[i] / n; my += p[i + 1] / n; }
  let xx = 0, xy = 0, yy = 0;
  for (let i = 0; i < p.length; i += 3) { const a = p[i] - mx, b = p[i + 1] - my; xx += a * a; xy += a * b; yy += b * b; }
  const dir = Math.atan2(2 * xy, xx - yy) / 2, cx = Math.cos(dir), cy = Math.sin(dir);
  const along: number[] = [];
  for (let i = 0; i < p.length; i += 3) along.push((p[i] - mx) * cx + (p[i + 1] - my) * cy);
  const span = Math.max(...along) - Math.min(...along);
  if (span < 18) return false;
  let turns = 0, low = along[0], high = along[0], up: boolean | null = null;
  for (const v of along) {
    low = Math.min(low, v); high = Math.max(high, v);
    if (up !== false && v < high - span * 0.5) { if (up) turns++; up = false; low = v; }
    else if (up !== true && v > low + span * 0.5) { if (up === false) turns++; up = true; high = v; }
  }
  return turns >= 4;
}

/** Whether a scribble covers most of something. Pictures and tape are left alone. */
export function covered(e: El, p: number[]): boolean {
  if (e.t === "image" || e.t === "tape") return false;
  const near = (x: number, y: number) => {
    for (let i = 3; i < p.length; i += 3) if (segDist(x, y, p[i - 3], p[i - 2], p[i], p[i + 1]) <= 8) return true;
    return false;
  };
  if (e.t === "text") {
    const xs = p.filter((_, i) => i % 3 === 0), b = boxOf(e);
    return contains(b, b.x + b.w / 2, (p[1] + p[p.length - 2]) / 2) && Math.max(...xs) - Math.min(...xs) > b.w * 0.45 && near(b.x + b.w / 2, b.y + b.h / 2);
  }
  const pts = asStrokes(e).flatMap((s) => { const q = dense(s.p, 6); return q.length > 3 ? q : s.p; });
  let hit = 0;
  for (let i = 0; i < pts.length; i += 3) if (near(pts[i], pts[i + 1])) hit++;
  return hit / (pts.length / 3) > 0.6;
}
