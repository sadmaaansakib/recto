import { useSyncExternalStore } from "react";
import type { Nib } from "./nib.ts";
import type { Pressure } from "./pressure.ts";
import type { ShapeKind } from "./types.ts";

export type Tool = "pen" | "marker" | "eraser" | "lasso" | "shape" | "text" | "sticker" | "tape" | "cut" | "hand";
export type PenKind = Nib | "brush";
export type Pen = { kind: PenKind; c: string; w: number };
export type Tools = {
  tool: Tool;
  /** The pens laid out above the page, and which one is in hand. */
  pens: Pen[];
  at: number;
  marker: { c: string; w: number };
  shape: ShapeKind;
  sticker: string;
  tape: string;
  textSize: number;
  /** Rub out only what the eraser touches, or the whole line. */
  rubPart: boolean;
  rubSize: number;
  rubMarkerOnly: boolean;
  /** What the lasso picks up. */
  pick: { pen: boolean; marker: boolean; rest: boolean };
  /** Fingers draw until a pen is seen; after that they only move the page, so a resting palm is safe. */
  finger: boolean;
  penSeen: boolean;
  /** One finger moves the page. When off it takes two, so a resting hand never can. */
  fingerScroll: boolean;
  /** Holding still at the end of a stroke turns it into a neat shape. */
  tidy: boolean;
  /** Scribbling back and forth over ink rubs it out. */
  scribble: boolean;
  night: boolean;
  pressure: Pressure;
};

export const INKS = ["#16233f", "#2456c4", "#c4352b", "#1f7a4d", "#8a3ea8", "#c26a00"];
export const MARKERS = ["#ffe14d", "#a8ecb5", "#ffbfd6", "#a9dcff"];
export const PEN_WIDTHS = [1.6, 2.4, 3.8];
export const MARKER_WIDTHS = [14, 22, 34];
export const RUB_SIZES = [5, 10, 22];

const KEY = "recto-tools";
const initial: Tools = {
  tool: "pen",
  pens: [
    { kind: "ball", c: INKS[0], w: 2.4 }, { kind: "ball", c: INKS[2], w: 2.4 },
    { kind: "fountain", c: INKS[1], w: 2.4 }, { kind: "pencil", c: "#4a5568", w: 2.4 },
  ],
  at: 0, marker: { c: MARKERS[0], w: 22 }, shape: "rect", sticker: "⭐", tape: "#7fa89c", textSize: 20,
  rubPart: false, rubSize: 10, rubMarkerOnly: false, pick: { pen: true, marker: true, rest: true },
  finger: true, penSeen: false, fingerScroll: true, tidy: true, scribble: true, night: false, pressure: "low",
};
const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");
let state: Tools = { ...initial, ...saved };
if (saved.pen && !saved.pens) {
  // From when there was one pen, and before that a marker-thick one.
  const w = PEN_WIDTHS.includes(saved.pen.w) ? saved.pen.w : PEN_WIDTHS[saved.pen.w < 3 ? 0 : saved.pen.w < 5 ? 1 : 2];
  state.pens = [{ kind: saved.penKind ?? "ball", c: saved.pen.c, w }, ...initial.pens.slice(1)];
}
if (state.tool === "cut") state.tool = "pen";
const subs = new Set<() => void>();
export const tools = {
  get: () => state,
  set(p: Partial<Tools>) {
    state = { ...state, ...p };
    localStorage.setItem(KEY, JSON.stringify(state));
    subs.forEach((f) => f());
  },
  pen: () => state.pens[state.at] ?? state.pens[0],
  setPen(p: Partial<Pen>) {
    tools.set({ pens: state.pens.map((x, i) => (i === state.at ? { ...x, ...p } : x)) });
  },
  dropPen() {
    if (state.pens.length > 1) tools.set({ pens: state.pens.filter((_, i) => i !== state.at), at: Math.min(state.at, state.pens.length - 2) });
  },
  sawPen() {
    if (!state.penSeen) tools.set({ penSeen: true, finger: false });
  },
};
export const useTools = () => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), tools.get);
