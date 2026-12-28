import { useSyncExternalStore } from "react";
import type { Nib } from "./nib.ts";
import type { Pressure } from "./pressure.ts";
import type { ShapeKind } from "./types.ts";

export type Tool = "pen" | "marker" | "eraser" | "lasso" | "shape" | "text" | "tape" | "cut" | "hand";
export type PenKind = Nib | "brush";
export type Tools = {
  tool: Tool;
  pen: { c: string; w: number };
  marker: { c: string; w: number };
  shape: ShapeKind;
  tape: string;
  textSize: number;
  /** Fingers draw until a pen is seen; after that they only move the page, so a resting palm is safe. */
  finger: boolean;
  penSeen: boolean;
  penKind: PenKind;
  /** Holding still at the end of a stroke turns it into a neat shape. */
  tidy: boolean;
  pressure: Pressure;
};

export const INKS = ["#16233f", "#2456c4", "#c4352b", "#1f7a4d", "#8a3ea8", "#c26a00"];
export const MARKERS = ["#ffe14d", "#a8ecb5", "#ffbfd6", "#a9dcff"];
export const PEN_WIDTHS = [1.6, 2.4, 3.8];
export const MARKER_WIDTHS = [14, 22, 34];

const KEY = "recto-tools";
const initial: Tools = {
  tool: "pen", pen: { c: INKS[0], w: 2.4 }, marker: { c: MARKERS[0], w: 22 },
  shape: "rect", tape: "#7fa89c", textSize: 20, finger: true, penSeen: false, penKind: "ball", tidy: true, pressure: "low",
};
let state: Tools = { ...initial, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
// Pens used to be marker-thick; move a saved width to the nearest of today's.
if (!PEN_WIDTHS.includes(state.pen.w)) state.pen = { ...state.pen, w: PEN_WIDTHS[state.pen.w < 3 ? 0 : state.pen.w < 5 ? 1 : 2] };
if (state.tool === "cut") state.tool = "pen";
const subs = new Set<() => void>();
export const tools = {
  get: () => state,
  set(p: Partial<Tools>) {
    state = { ...state, ...p };
    localStorage.setItem(KEY, JSON.stringify(state));
    subs.forEach((f) => f());
  },
  sawPen() {
    if (!state.penSeen) tools.set({ penSeen: true, finger: false });
  },
};
export const useTools = () => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), tools.get);
