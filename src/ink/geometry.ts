import type { Box, El, Shape, ShapeKind, Stroke } from "./types.ts";

export const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
export const contains = (b: Box, x: number, y: number) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
export const union = (boxes: Box[]): Box => {
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
  return {
    x, y,
    w: Math.max(...boxes.map((b) => b.x + b.w)) - x,
    h: Math.max(...boxes.map((b) => b.y + b.h)) - y,
  };
};

const boxes = new WeakMap<El, Box>();
export function boxOf(e: El): Box {
  const hit = boxes.get(e);
  if (hit) return hit;
  let b: Box;
  if (e.t === "stroke" || e.t === "shape") {
    // An arrowhead can reach past the line it sits on, so measure what is drawn.
    const p = e.t === "stroke" ? e.p : outline(e).flat(2);
    const step = e.t === "stroke" ? 3 : 2;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < p.length; i += step) {
      x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]);
      y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]);
    }
    const pad = e.w / 2 + 1;
    b = { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 };
  } else b = { x: e.x, y: e.y, w: e.w, h: e.h };
  boxes.set(e, b);
  return b;
}

export const segDist = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = bx - ax, dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};

type P = [number, number];
const arc = (cx: number, cy: number, rx: number, ry: number, from: number, to: number, n: number): P[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / n;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
  });

/** A shape as the pen strokes that would draw it. Drawing, erasing and the lasso all use these. */
export function outline(e: Pick<Shape, "s" | "p"> & { w?: number }): P[][] {
  const [x1, y1, x2, y2] = e.p;
  const head = (ax: number, ay: number, bx: number, by: number): P[] => {
    const a = Math.atan2(by - ay, bx - ax), len = Math.min(Math.hypot(bx - ax, by - ay) * 0.45, 9 + (e.w ?? 4) * 2);
    const wing = (d: number): P => [bx - len * Math.cos(a + d), by - len * Math.sin(a + d)];
    return [wing(0.5), [bx, by], wing(-0.5)];
  };
  if (e.s === "line" || e.s === "dash") return [[[x1, y1], [x2, y2]]];
  if (e.s === "arrow") return [[[x1, y1], [x2, y2]], head(x1, y1, x2, y2)];
  if (e.s === "arrows") return [[[x1, y1], [x2, y2]], head(x1, y1, x2, y2), head(x2, y2, x1, y1)];
  if (e.s === "tri" && e.p.length === 6) return [[[x1, y1], [x2, y2], [e.p[4], e.p[5]], [x1, y1]]];

  const l = Math.min(x1, x2), t = Math.min(y1, y2), w = Math.abs(x2 - x1), h = Math.abs(y2 - y1), r = l + w, b = t + h;
  const at = (...pts: P[]): P[][] => {
    const all = pts.map(([x, y]): P => [l + x * w, t + y * h]);
    return [[...all, all[0]]];
  };
  const T = Math.PI * 2;
  switch (e.s) {
    case "rect": return at([0, 0], [1, 0], [1, 1], [0, 1]);
    case "tri": return at([0.5, 0], [1, 1], [0, 1]);
    case "right": return at([0, 0], [1, 1], [0, 1]);
    case "diamond": return at([0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]);
    case "para": return at([0.25, 0], [1, 0], [0.75, 1], [0, 1]);
    case "trap": return at([0.22, 0], [0.78, 0], [1, 1], [0, 1]);
    case "pent": return at([0.5, 0], [1, 0.38], [0.81, 1], [0.19, 1], [0, 0.38]);
    case "hex": return at([0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]);
    case "star": return at([0.5, 0], [0.62, 0.38], [1, 0.38], [0.69, 0.62], [0.81, 1], [0.5, 0.77], [0.19, 1], [0.31, 0.62], [0, 0.38], [0.38, 0.38]);
    case "round": {
      const c = Math.min(w, h) * 0.22, q = T / 4;
      const pts = [...arc(r - c, t + c, c, c, -q, 0, 8), ...arc(r - c, b - c, c, c, 0, q, 8), ...arc(l + c, b - c, c, c, q, 2 * q, 8), ...arc(l + c, t + c, c, c, 2 * q, 3 * q, 8)];
      return [[...pts, pts[0]]];
    }
    case "cylinder": {
      const ry = Math.min(h * 0.16, w * 0.22), cx = l + w / 2;
      return [arc(cx, t + ry, w / 2, ry, 0, T, 40), [[l, t + ry], ...arc(cx, b - ry, w / 2, ry, T / 2, 0, 20), [r, t + ry]]];
    }
    case "axes": {
      // Room below and to the left of the origin, so negative values fit too.
      const ox = l + w * 0.12, oy = b - h * 0.12;
      return [[[l, oy], [r, oy]], head(l, oy, r, oy), [[ox, b], [ox, t]], head(ox, b, ox, t)];
    }
    default: return [arc(l + w / 2, t + h / 2, w / 2, h / 2, 0, T, 64)];
  }
}

export const isLine = (s: ShapeKind) => s === "line" || s === "dash" || s === "arrow" || s === "arrows";
/** The shape for a drag, nudged to a square, circle or straight line when it is nearly one (or always, if asked). */
export function dragged(s: ShapeKind, x1: number, y1: number, x: number, y: number, exact = false): number[] {
  let x2 = x, y2 = y;
  const w = Math.abs(x2 - x1), h = Math.abs(y2 - y1);
  if (isLine(s)) {
    const step = Math.PI / (exact ? 12 : 4), a = Math.atan2(y2 - y1, x2 - x1), near = Math.round(a / step) * step;
    if (exact || Math.abs(a - near) < 0.05) {
      const len = Math.hypot(w, h);
      x2 = x1 + len * Math.cos(near);
      y2 = y1 + len * Math.sin(near);
    }
  } else if (exact || Math.abs(w - h) < Math.max(w, h) * 0.07) {
    const side = Math.max(w, h);
    x2 = x1 + side * (x2 < x1 ? -1 : 1);
    y2 = y1 + side * (y2 < y1 ? -1 : 1);
  }
  return [x1, y1, x2, y2].map(r1);
}

const linesOf = (e: Stroke | Shape): P[][] => {
  if (e.t === "shape") return outline(e);
  const out: P[] = [];
  for (let i = 0; i < e.p.length; i += 3) out.push([e.p[i], e.p[i + 1]]);
  return [out];
};

export function hits(e: El, x: number, y: number, r: number): boolean {
  const b = boxOf(e);
  if (!contains({ x: b.x - r, y: b.y - r, w: b.w + 2 * r, h: b.h + 2 * r }, x, y)) return false;
  if (e.t !== "stroke" && e.t !== "shape") return true;
  const reach = r + e.w / 2;
  for (const pts of linesOf(e)) {
    if (pts.length === 1 && Math.hypot(pts[0][0] - x, pts[0][1] - y) <= reach) return true;
    for (let i = 1; i < pts.length; i++)
      if (segDist(x, y, ...pts[i - 1], ...pts[i]) <= reach) return true;
  }
  return false;
}

export function inPolygon(x: number, y: number, poly: [number, number][]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Ink counts as lassoed when most of it is inside, so a loose loop still works. */
export function lassoed(e: El, poly: [number, number][]) {
  if (e.t === "stroke" || e.t === "shape") {
    const pts = linesOf(e).flat();
    return pts.filter(([x, y]) => inPolygon(x, y, poly)).length > pts.length * 0.55;
  }
  return inPolygon(e.x + e.w / 2, e.y + e.h / 2, poly);
}

const r1 = (n: number) => Math.round(n * 10) / 10;
/** Moves by (dx, dy) and scales by k around (ox, oy). */
export function transform<E extends El>(e: E, dx: number, dy: number, k = 1, ox = 0, oy = 0): E {
  const X = (x: number) => r1(ox + (x - ox) * k + dx), Y = (y: number) => r1(oy + (y - oy) * k + dy);
  if (e.t === "stroke") return { ...e, w: e.w * k, p: e.p.map((v, i) => (i % 3 === 0 ? X(v) : i % 3 === 1 ? Y(v) : v)) };
  if (e.t === "shape") return { ...e, w: e.w * k, p: e.p.map((v, i) => (i % 2 ? Y(v) : X(v))) };
  const moved = { ...e, x: X(e.x), y: Y(e.y), w: r1(e.w * k), h: r1(e.h * k) };
  if (moved.t === "text") moved.size = r1(moved.size * k);
  return moved;
}

/**
 * Tidies a stroke held still at its end: line, triangle, rectangle or oval.
 * Returns null when it does not look like any of them, so handwriting is safe.
 */
export function recognise(p: number[]): Pick<Shape, "s" | "p"> | null {
  const pts: [number, number][] = [];
  for (let i = 0; i < p.length; i += 3) pts.push([p[i], p[i + 1]]);
  if (pts.length < 3) return null;
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  const [a, z] = [pts[0], pts[pts.length - 1]];
  const chord = Math.hypot(z[0] - a[0], z[1] - a[1]);
  if (len < 24) return null;
  if (chord / len > 0.93) {
    let [x2, y2] = z;
    const deg = Math.abs((Math.atan2(y2 - a[1], x2 - a[0]) * 180) / Math.PI);
    if (deg < 4 || deg > 176) y2 = a[1];
    else if (Math.abs(deg - 90) < 4) x2 = a[0];
    return { s: "line", p: [a[0], a[1], x2, y2].map(r1) };
  }
  if (chord / len > 0.18) return null;

  const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
  const x1 = Math.min(...xs), x2 = Math.max(...xs), y1 = Math.min(...ys), y2 = Math.max(...ys);
  const size = Math.hypot(x2 - x1, y2 - y1);
  const fit = (s: Pick<Shape, "s" | "p">) => {
    const o = outline(s)[0];
    let sum = 0;
    for (const [x, y] of pts) {
      let best = Infinity;
      for (let i = 1; i < o.length; i++) best = Math.min(best, segDist(x, y, ...o[i - 1], ...o[i]));
      sum += best;
    }
    return sum / pts.length / size;
  };
  // The biggest triangle inside the stroke: farthest point from the centre, and so on.
  const far = (score: (q: [number, number]) => number) => pts.reduce((m, q) => (score(q) > score(m) ? q : m));
  const c: [number, number] = [(x1 + x2) / 2, (y1 + y2) / 2];
  const A = far((q) => Math.hypot(q[0] - c[0], q[1] - c[1]));
  const B = far((q) => Math.hypot(q[0] - A[0], q[1] - A[1]));
  const C = far((q) => segDist(q[0], q[1], ...A, ...B));
  const ranked = ([
    { s: "rect", p: [x1, y1, x2, y2].map(r1) },
    { s: "oval", p: [x1, y1, x2, y2].map(r1) },
    { s: "tri", p: [...A, ...B, ...C].map(r1) },
  ] as Pick<Shape, "s" | "p">[]).map((s) => ({ s, e: fit(s) })).sort((m, n) => m.e - n.e);
  return ranked[0].e < 0.045 ? ranked[0].s : null;
}
