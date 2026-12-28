import type { Nib } from "./nib.ts";

export type Paper = "blank" | "ruled" | "grid" | "dots" | "cornell" | "narrow" | "iso" | "music" | "todo" | "day" | "week";
export type PageData = {
  order: number; w: number; h: number; paper: Paper;
  /** Paper colour, white if absent. */
  tint?: string;
  file?: string; pdfPage?: number; text?: string;
};

type Base = { z: number };
/** `p` is x, y, pressure repeated, in page units. Without a `nib` it is the soft brush, as all early ink was. */
export type Stroke = Base & { t: "stroke"; tool: "pen" | "marker"; nib?: Nib; c: string; w: number; p: number[] };
export type ShapeKind =
  | "line" | "dash" | "arrow" | "arrows"
  | "rect" | "round" | "oval" | "tri" | "right" | "diamond" | "para" | "trap" | "pent" | "hex" | "star"
  | "cylinder" | "axes";
/** `p` is two opposite corners (or the two ends of a line). A tidied triangle keeps its three corners instead. */
export type Shape = Base & { t: "shape"; s: ShapeKind; c: string; w: number; p: number[] };
export type Text = Base & { t: "text"; x: number; y: number; w: number; h: number; size: number; c: string; text: string };
export type Image = Base & { t: "image"; x: number; y: number; w: number; h: number; file: string };
export type Tape = Base & { t: "tape"; x: number; y: number; w: number; h: number; c: string };
export type El = Stroke | Shape | Text | Image | Tape;

export type Box = { x: number; y: number; w: number; h: number };
