import { describe, expect, it } from "vitest";
import { boxOf, dragged, hits, lassoed, outline, recognise, transform } from "../src/ink/geometry.ts";
import { trace as ink } from "../src/ink/nib.ts";
import { soften } from "../src/ink/pressure.ts";
import type { Shape, ShapeKind, Stroke } from "../src/ink/types.ts";
import { addDays, daysBetween, review, type Schedule } from "../src/lib/srs.ts";

describe("redo schedule", () => {
  it("spreads out as a problem gets easier", () => {
    let s: Schedule | undefined, today = "2027-01-01";
    const gaps: number[] = [];
    for (let i = 0; i < 4; i++) { s = review(s, "solid", today); gaps.push(s.interval); today = s.due; }
    expect(gaps[0]).toBe(3);
    expect([...gaps].sort((a, b) => a - b)).toEqual(gaps);
  });
  it("brings a stuck problem back tomorrow", () =>
    expect(review({ due: "2027-01-01", interval: 40, ease: 2.3, reps: 5 }, "stuck", "2027-01-01").due).toBe("2027-01-02"));
  it("always lands before the exam", () => {
    const strong = { due: "", interval: 60, ease: 2.6, reps: 6 };
    for (let left = 2; left < 60; left++) {
      const exam = addDays("2027-01-01", left);
      expect(review(strong, "easy", "2027-01-01", exam).due < exam, `${left} days left`).toBe(true);
    }
  });
  it("counts days across months and clock changes", () => {
    expect(addDays("2027-02-27", 3)).toBe("2027-03-02");
    expect(daysBetween("2027-03-01", "2027-04-01")).toBe(31);
  });
});

const wobble = (i: number) => Math.sin(i * 1.7) * 1.5;
const trace = (corners: [number, number][], n = 20) => {
  const p: number[] = [];
  for (let c = 1; c < corners.length; c++)
    for (let i = 0; i < n; i++) {
      const [a, b] = [corners[c - 1], corners[c]];
      p.push(a[0] + ((b[0] - a[0]) * i) / n + wobble(i), a[1] + ((b[1] - a[1]) * i) / n + wobble(i + 9), 0.5);
    }
  return p;
};
describe("hold to tidy", () => {
  it("knows a line, box, triangle and oval", () => {
    expect(recognise(trace([[10, 10], [300, 60]]))?.s).toBe("line");
    expect(recognise(trace([[0, 0], [200, 0], [200, 120], [0, 120], [0, 0]]))?.s).toBe("rect");
    expect(recognise(trace([[100, 0], [200, 170], [0, 170], [100, 0]]))?.s).toBe("tri");
    const oval = Array.from({ length: 60 }, (_, i) => [100 + 90 * Math.cos(i / 9.5) + wobble(i), 80 + 60 * Math.sin(i / 9.5), 0.5]).flat();
    expect(recognise(oval)?.s).toBe("oval");
  });
  it("leaves handwriting alone", () => {
    const scribble = Array.from({ length: 80 }, (_, i) => [i * 3, 50 + Math.sin(i / 3) * 25, 0.5]).flat();
    expect(recognise(scribble)).toBeNull();
  });
});

describe("pressure sensitivity", () => {
  it("goes from an even line to the pen's full range", () => {
    expect([soften(0.1, "off"), soften(0.9, "off")]).toEqual([0.5, 0.5]);
    const swing = (["off", "low", "medium", "high"] as const).map((l) => soften(0.9, l) - soften(0.1, l));
    expect([...swing].sort((a, b) => a - b)).toEqual(swing);
    expect(soften(0.9, "high")).toBeCloseTo(0.9);
  });
});

describe("pens", () => {
  const line = (pts: number[][]) => pts.flatMap(([x, y, q = 0.5]) => [x, y, q]);
  const near = (dots: number[][], x: number, y: number) => Math.min(...dots.map((d) => Math.hypot(d[0] - x, d[1] - y)));
  it("start and end exactly where the tip did", () => {
    const dots = ink(line([[10, 10], [12, 14], [15, 21], [22, 24]]), 2.4, "ball").flat();
    expect(dots[0].slice(0, 2)).toEqual([10, 10]);
    expect(dots.at(-1)!.slice(0, 2)).toEqual([22, 24]);
  });
  it("keep a sharp corner sharp", () => {
    const v = [...Array.from({ length: 21 }, (_, i) => [i, i * 2]), ...Array.from({ length: 20 }, (_, i) => [21 + i, 38 - i * 2])];
    const pieces = ink(line(v), 2.4, "ball");
    expect(near(pieces.flat(), 20, 40)).toBeLessThan(0.01);
    expect(pieces.length).toBeGreaterThan(1);
  });
  it("take out jitter without shrinking a small letter", () => {
    const o = Array.from({ length: 60 }, (_, i) => [50 + 6 * Math.cos(i / 9.5), 50 + 6 * Math.sin(i / 9.5) + (i % 2 ? 0.12 : -0.12)]);
    for (const [x, y] of ink(line(o), 2.4, "ball").flat().slice(3, -3)) expect(Math.abs(Math.hypot(x - 50, y - 50) - 6)).toBeLessThan(0.25);
  });
  it("hold a ballpoint nearly even, and shade a fountain pen by direction", () => {
    const at = (nib: "ball" | "fountain", x: number, y: number, q = 0.5) => ink(line([[0, 0, q], [x, y, q], [2 * x, 2 * y, q]]), 2, nib)[0][1][2];
    expect(at("ball", 9, 0, 0.67) / at("ball", 9, 0, 0.33)).toBeLessThan(1.15);
    expect(at("fountain", 9, 9) / at("fountain", 9, -9)).toBeGreaterThan(1.6);
  });
});

describe("shapes", () => {
  const kinds: ShapeKind[] = ["line", "dash", "arrow", "arrows", "rect", "round", "oval", "tri", "right", "diamond", "para", "trap", "pent", "hex", "star", "cylinder", "axes"];
  it.each(kinds)("%s fills its drag in any direction and can be erased", (s) => {
    for (const p of [[10, 20, 210, 140], [210, 140, 10, 20]]) {
      const e: Shape = { t: "shape", s, c: "#000", w: 4, p, z: 1 };
      const pts = outline(e).flat(), xs = pts.map((q) => q[0]);
      expect(pts.flat().every(Number.isFinite)).toBe(true);
      expect(Math.min(...xs)).toBeCloseTo(10, 0);
      expect(Math.max(...xs)).toBeCloseTo(210, 0);
      expect(boxOf(e).w).toBeGreaterThanOrEqual(200);
      expect(hits(e, ...pts[0], 3)).toBe(true);
    }
  });
  it("snaps a nearly square drag, and a nearly level line", () => {
    expect(dragged("oval", 0, 0, 100, 96)).toEqual([0, 0, 100, 100]);
    expect(dragged("rect", 0, 0, 100, 60)).toEqual([0, 0, 100, 60]);
    expect(dragged("arrow", 0, 0, 100, 2)[3]).toBe(0);
    expect(dragged("rect", 0, 0, 100, 60, true)).toEqual([0, 0, 100, 100]);
  });
  it("does not erase across the gap between an arrow's head and tail", () => {
    const axes: Shape = { t: "shape", s: "axes", c: "#000", w: 2, p: [0, 0, 200, 200], z: 1 };
    expect(hits(axes, 110, 90, 3)).toBe(false);
  });
});

describe("picking ink", () => {
  const s: Stroke = { t: "stroke", tool: "pen", c: "#000", w: 4, p: [0, 0, 0.5, 100, 0, 0.5], z: 1 };
  it("erases what the pointer touches", () => {
    expect(hits(s, 50, 5, 5)).toBe(true);
    expect(hits(s, 50, 30, 5)).toBe(false);
  });
  it("lassoes and moves", () => {
    expect(lassoed(s, [[-10, -10], [110, -10], [110, 10], [-10, 10]])).toBe(true);
    expect(transform(s, 10, 20).p).toEqual([10, 20, 0.5, 110, 20, 0.5]);
  });
});
