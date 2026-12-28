export type Paper = "blank" | "ruled" | "grid" | "dots" | "cornell";
export type PageData = {
  order: number; w: number; h: number; paper: Paper;
  file?: string; pdfPage?: number; text?: string;
};

type Base = { z: number };
/** `p` is x, y, pressure repeated, in page units. */
export type Stroke = Base & { t: "stroke"; tool: "pen" | "marker"; c: string; w: number; p: number[] };
export type Shape = Base & { t: "shape"; s: "line" | "rect" | "oval" | "tri"; c: string; w: number; p: number[] };
export type Text = Base & { t: "text"; x: number; y: number; w: number; h: number; size: number; c: string; text: string };
export type Image = Base & { t: "image"; x: number; y: number; w: number; h: number; file: string };
export type Tape = Base & { t: "tape"; x: number; y: number; w: number; h: number; c: string };
export type El = Stroke | Shape | Text | Image | Tape;

export type Box = { x: number; y: number; w: number; h: number };
