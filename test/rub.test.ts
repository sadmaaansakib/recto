import { describe, expect, it } from "vitest";
import { asStrokes, covered, isScribble, rubLine } from "../src/ink/rub.ts";
import { parseRange } from "../src/lib/range.ts";
import type { Shape, Stroke } from "../src/ink/types.ts";

const line = (pts: number[][]) => pts.flatMap(([x, y]) => [x, y, 0.5]);
const stroke = (pts: number[][]): Stroke => ({ t: "stroke", tool: "pen", nib: "ball", c: "#000", w: 2, z: 1, p: line(pts) });
/** Back and forth across x1..x2, drifting down a little. */
const scribble = (x1: number, x2: number, y: number, times = 6) =>
  line(Array.from({ length: times }, (_, k) => Array.from({ length: 11 }, (_, i) => [k % 2 ? x2 - ((x2 - x1) * i) / 10 : x1 + ((x2 - x1) * i) / 10, y + k * 1.5 + i * 0.1])).flat());

describe("rubbing out part of a line", () => {
  it("splits it in two, even between far-apart samples", () => {
    const parts = rubLine(line([[0, 0], [100, 0]]), 2, 50, 0, 10);
    expect(parts.length).toBe(2);
    expect(parts[0].at(-3)).toBeLessThan(40);
    expect(parts[1][0]).toBeGreaterThan(60);
    expect([parts[0][0], parts[1].at(-3)]).toEqual([0, 100]);
  });
  it("leaves an untouched line alone and removes a dot", () => {
    const p = line([[0, 0], [100, 0]]);
    expect(rubLine(p, 2, 50, 30, 10)[0]).toBe(p);
    expect(rubLine(line([[5, 5]]), 2, 5, 6, 10)).toEqual([]);
  });
  it("turns a shape into lines that cover the same outline", () => {
    const box: Shape = { t: "shape", s: "rect", c: "#000", w: 4, p: [0, 0, 50, 30], z: 1 };
    expect(asStrokes(box)[0].p.length / 3).toBe(5);
  });
});

describe("scribble to erase", () => {
  it("knows a scribble from handwriting", () => {
    expect(isScribble(scribble(0, 60, 0))).toBe(true);
    const www = line(Array.from({ length: 120 }, (_, i) => [i, Math.abs((i % 20) - 10) * 2]));
    const loops = line(Array.from({ length: 200 }, (_, i) => [i * 0.6 - Math.sin(i / 5) * 9, Math.cos(i / 5) * 11]));
    const o = line(Array.from({ length: 60 }, (_, i) => [20 * Math.cos(i / 9), 20 * Math.sin(i / 9)]));
    const eight = line(Array.from({ length: 90 }, (_, i) => [10 * Math.sin(i / 7), 20 * Math.cos(i / 14)]));
    for (const p of [www, loops, o, eight, line([[0, 0], [80, 3]])]) expect(isScribble(p)).toBe(false);
  });
  it("takes what it covers and nothing beside it", () => {
    const s = scribble(0, 60, 0);
    expect(covered(stroke([[5, 3], [55, 5]]), s)).toBe(true);
    expect(covered(stroke([[5, 40], [55, 40]]), s)).toBe(false);
    expect(covered(stroke([[30, 4], [400, 4]]), s)).toBe(false);
    expect(covered({ t: "image", x: 0, y: 0, w: 60, h: 10, file: "f", z: 1 }, s)).toBe(false);
  });
});

it("reads page ranges", () => {
  expect(parseRange("1-3, 5", 9)).toEqual([1, 2, 3, 5]);
  expect(parseRange("4, 2-4", 9)).toEqual([2, 3, 4]);
  for (const bad of ["", "0", "3-1", "8-12", "two"]) expect(parseRange(bad, 9)).toBeNull();
});
