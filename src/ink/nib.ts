/**
 * Pens that behave like pens. The line goes through where the tip went: no lag,
 * no rounded-off corners, only the sensor's jitter taken out. Pure maths, no canvas.
 */
export type Nib = "ball" | "fountain" | "pencil";
/** x, y and half the line's width. */
export type Dot = [number, number, number];

const STEP = 1.2;
const CORNER = Math.PI / 3;
const turn = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
const blur = (v: number[], times: number) => {
  for (let n = 0; n < times; n++) v = v.map((x, i) => (i && i < v.length - 1 ? (v[i - 1] + 2 * x + v[i + 1]) / 4 : x));
  return v;
};

/** The path of the tip, cut wherever it turns too sharply for one smooth outline. */
export function trace(p: number[], w: number, nib: Nib): Dot[][] {
  let xs: number[] = [], ys: number[] = [], ps: number[] = [];
  for (let i = 0; i < p.length; i += 3) {
    const n = xs.length;
    if (n && Math.hypot(p[i] - xs[n - 1], p[i + 1] - ys[n - 1]) < 0.05) continue;
    xs.push(p[i]); ys.push(p[i + 1]); ps.push(p[i + 2]);
  }
  const n = xs.length;
  if (!n) return [];
  if (n === 1) return [[[xs[0], ys[0], (w / 2) * 1.15]]];
  ps = blur(ps, 3);

  // A corner is judged over a short stretch either side, so jitter between two samples is not one.
  const corner = xs.map((x, i) => {
    if (!i || i === n - 1) return false;
    let a = i - 1, b = i + 1;
    while (a > 0 && Math.hypot(xs[a] - x, ys[a] - ys[i]) < 2.5) a--;
    while (b < n - 1 && Math.hypot(xs[b] - x, ys[b] - ys[i]) < 2.5) b++;
    return turn(Math.atan2(ys[i] - ys[a], x - xs[a]), Math.atan2(ys[b] - ys[i], xs[b] - x)) > CORNER;
  });
  for (let pass = 0; pass < 2; pass++) {
    const ox = xs, oy = ys;
    const soft = (v: number[], i: number) => {
      if (!i || i === n - 1 || corner[i]) return v[i];
      const gap = (Math.hypot(ox[i] - ox[i - 1], oy[i] - oy[i - 1]) + Math.hypot(ox[i + 1] - ox[i], oy[i + 1] - oy[i])) / 2;
      const k = 0.5 * Math.min(1, 2 / gap); // far-apart samples are movement, not jitter
      return v[i] * (1 - k) + ((v[i - 1] + v[i + 1]) / 2) * k;
    };
    xs = ox.map((_, i) => soft(ox, i));
    ys = oy.map((_, i) => soft(oy, i));
  }

  // A curve through every point, with separate directions in and out of a corner.
  const d: number[] = [], ux: number[] = [], uy: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const len = Math.hypot(xs[i + 1] - xs[i], ys[i + 1] - ys[i]) || 1e-6;
    d.push(len); ux.push((xs[i + 1] - xs[i]) / len); uy.push((ys[i + 1] - ys[i]) / len);
  }
  const heading = (i: number, seg: number): [number, number] => {
    if (!i || i === n - 1 || corner[i]) return [ux[seg], uy[seg]];
    const t = d[i - 1] + d[i];
    return [(ux[i - 1] * d[i] + ux[i] * d[i - 1]) / t, (uy[i - 1] * d[i] + uy[i] * d[i - 1]) / t];
  };
  const X = [xs[0]], Y = [ys[0]], P = [ps[0]];
  for (let i = 0; i < n - 1; i++) {
    const [ax, ay] = heading(i, i), [bx, by] = heading(i + 1, i), m = Math.ceil(d[i] / STEP);
    for (let j = 1; j <= m; j++) {
      const t = j / m, t2 = t * t, t3 = t2 * t;
      const h0 = 2 * t3 - 3 * t2 + 1, h1 = (t3 - 2 * t2 + t) * d[i], h2 = 3 * t2 - 2 * t3, h3 = (t3 - t2) * d[i];
      X.push(h0 * xs[i] + h1 * ax + h2 * xs[i + 1] + h3 * bx);
      Y.push(h0 * ys[i] + h1 * ay + h2 * ys[i + 1] + h3 * by);
      P.push(ps[i] + (ps[i + 1] - ps[i]) * t);
    }
  }

  const dir = X.map((_, i) => { const a = Math.min(i, X.length - 2); return Math.atan2(Y[a + 1] - Y[a], X[a + 1] - X[a]); });
  // A ballpoint hardly changes. A fountain pen's flat tip is broad one way and fine the other.
  const R = blur(P.map((q, i) => (w / 2) * (nib === "ball" ? 0.82 + 0.36 * q : nib === "pencil" ? 0.65 + 0.7 * q : (0.55 + 0.6 * Math.abs(Math.sin(dir[i] + 0.7))) * (0.6 + 0.8 * q))), nib === "fountain" ? 4 : 0);

  const out: Dot[][] = [[[X[0], Y[0], R[0]]]];
  for (let i = 1; i < X.length; i++) {
    const dot: Dot = [X[i], Y[i], R[i]];
    out[out.length - 1].push(dot);
    if (i === X.length - 1) break;
    const a = turn(dir[i - 1], dir[i]), step = Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1]);
    if (a > 0.7 || a * R[i] > 0.8 * step) out.push([dot]);
  }
  return out;
}

type Pen = Pick<Path2D, "moveTo" | "lineTo" | "quadraticCurveTo" | "arc" | "closePath">;
/** Adds each piece as a closed outline with round ends, all wound the same way so overlaps stay filled. */
export function outlineInto(path: Pen, pieces: Dot[][]) {
  const Q = Math.PI / 2;
  for (const s of pieces) {
    const [x0, y0, r0] = s[0], last = s.length - 1;
    if (!last) { path.moveTo(x0 + r0, y0); path.arc(x0, y0, r0, 0, 4 * Q); path.closePath(); continue; }
    const at = s.map((_, i) => { const a = s[Math.max(0, i - 1)], b = s[Math.min(last, i + 1)]; return Math.atan2(b[1] - a[1], b[0] - a[0]); });
    const side = (i: number, q: number): [number, number] => [s[i][0] + s[i][2] * Math.cos(at[i] + q), s[i][1] + s[i][2] * Math.sin(at[i] + q)];
    const run = (pts: [number, number][]) => {
      for (let i = 1; i < pts.length - 1; i++) path.quadraticCurveTo(...pts[i], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
      path.lineTo(...pts[pts.length - 1]);
    };
    path.moveTo(...side(0, -Q));
    run(s.map((_, i) => side(i, -Q)));
    path.arc(s[last][0], s[last][1], s[last][2], at[last] - Q, at[last] + Q);
    run(s.map((_, i) => side(last - i, Q)));
    path.arc(x0, y0, r0, at[0] + Q, at[0] + 3 * Q);
    path.closePath();
  }
}
