import { Copy, Scissors, Trash2 } from "lucide-react";
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import type { Rec } from "../../shared/protocol.ts";
import { newId, nextRev } from "../lib/ids.ts";
import type { Draft, Space } from "../lib/space.ts";
import { boxOf, contains, dragged, hits, lassoed, recognise, transform, union } from "./geometry.ts";
import { drawEl, drawPage, fillStroke, FONT, LINE, pageToCanvas, strokePath, wrap } from "./render.ts";
import { soften } from "./pressure.ts";
import { asStrokes, covered, isScribble, rubLine } from "./rub.ts";
import { INKS, tools, useTools } from "./tools.ts";
import type { Box, El, PageData, Shape, Stroke, Tape, Text } from "./types.ts";

type Page = Rec<PageData>;
type PElement = Rec<El>;
type Pt = { x: number; y: number };
type Selection = { page: string; ids: Set<string>; box: Box };
type Editing = { page: string; id?: string; x: number; y: number; w: number; size: number; c: string; text: string };
type Action =
  | { t: "draw"; page: Page; stroke: Stroke; ahead: number[]; shape?: Shape }
  | { t: "shape"; page: Page; from: Pt; shape: Shape }
  | { t: "erase"; page: Page; ids: Set<string>; at: Pt; left: Map<string, Stroke[]> }
  | { t: "lasso"; page: Page; pts: [number, number][] }
  | { t: "move"; from: Pt; dx: number; dy: number }
  | { t: "scale"; from: Pt; k: number }
  | { t: "box"; page: Page; from: Pt; to: Pt; tool: "tape" | "cut" }
  | { t: "pan"; from: Pt; view: Pt; start: Pt; at: number; hold?: "slop" | "still" };

export type InkHandle = {
  undo(): void;
  redo(): void;
  goTo(index: number): void;
  zoom(k: number): void;
  fit(): void;
  center(): { page: Page; x: number; y: number } | null;
};

const GAP = 28;
const HANDLE = 9;
/** Touches this soon (ms) after the pen are the writing hand, not a wish to scroll. */
const WRITING = 800;
/** A contact this wide (px) is a palm, and a finger must travel this far (px) before the page follows it. */
const PALM = 80, SLOP = 12;
/** A brush swells, so it needs a bigger tip than a pen; a shape's line is drawn at three quarters of its width. */
const BRUSH = 1.75, SHAPE = 4 / 3;
const views = new Map<string, { x: number; y: number; scale: number }>();
const PEER_COLORS = ["#c4352b", "#1f7a4d", "#8a3ea8", "#c26a00", "#0f7f8c"];
export const peerColor = (id: string) => PEER_COLORS[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % PEER_COLORS.length];

/**
 * The writing surface: pages stacked in one scrolling view, drawn on two layers.
 * The lower holds finished ink and is redrawn only when something changes; the
 * upper holds the stroke in progress, so the pen never waits for the page.
 */
export function InkCanvas(props: {
  space: Space;
  pages: Page[];
  viewKey: string;
  readOnly?: boolean;
  ref?: Ref<InkHandle>;
  onCut?: (image: string, page: Page, text: string) => void;
  onPage?: (index: number) => void;
  onHistory?: (canUndo: boolean, canRedo: boolean) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const base = useRef<HTMLCanvasElement>(null);
  const live = useRef<HTMLCanvasElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const { night } = useTools();
  const latest = useRef(props);
  latest.current = props;
  const engine = useRef<ReturnType<typeof createEngine>>(null);

  useEffect(() => {
    const e = createEngine({
      host: host.current!, base: base.current!, live: live.current!, bar, field,
      props: () => latest.current, setSelection, setEditing,
    });
    engine.current = e;
    return () => e.destroy();
  }, [props.space, props.viewKey]);

  useEffect(() => engine.current?.layout(), [props.pages]);
  useEffect(() => engine.current?.overlaysChanged(selection, editing), [selection, editing]);
  useEffect(() => {
    if (editing) field.current?.focus({ preventScroll: true });
  }, [editing]);

  useImperativeHandle(props.ref, () => ({
    undo: () => engine.current?.undo(),
    redo: () => engine.current?.redo(),
    goTo: (i) => engine.current?.goTo(i),
    zoom: (k) => engine.current?.zoom(k),
    fit: () => engine.current?.fit(),
    center: () => engine.current?.center() ?? null,
  }), []);

  return (
    <div className={night ? "ink night" : "ink"} ref={host}>
      <canvas ref={base} />
      <canvas ref={live} className="ink-live" aria-label="Writing surface" />
      {selection && (
        <div className="float-bar" ref={bar} role="toolbar" aria-label="Selection">
          {INKS.slice(0, 4).map((c) => (
            <button key={c} className="swatch" style={{ background: c }} aria-label="Recolour" onClick={() => engine.current?.recolour(c)} />
          ))}
          <button className="icon" aria-label="Duplicate" title="Duplicate" onClick={() => engine.current?.duplicate()}><Copy /></button>
          {props.onCut && (
            <button className="icon" aria-label="Make a question" title="Make a question" onClick={() => engine.current?.cutSelection()}><Scissors /></button>
          )}
          <button className="icon danger" aria-label="Delete" title="Delete" onClick={() => engine.current?.removeSelection()}><Trash2 /></button>
        </div>
      )}
      {editing && (
        <textarea
          ref={field} className="ink-text" defaultValue={editing.text} aria-label="Text on page" spellCheck
          onInput={() => engine.current?.growField()}
          onBlur={() => engine.current?.commitText()}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") e.currentTarget.blur();
          }}
        />
      )}
    </div>
  );
}

function createEngine(o: {
  host: HTMLDivElement; base: HTMLCanvasElement; live: HTMLCanvasElement;
  bar: { current: HTMLDivElement | null }; field: { current: HTMLTextAreaElement | null };
  props: () => { space: Space; pages: Page[]; viewKey: string; readOnly?: boolean;
    onCut?: (image: string, page: Page, text: string) => void; onPage?: (i: number) => void; onHistory?: (u: boolean, r: boolean) => void };
  setSelection: (s: Selection | null) => void;
  setEditing: (e: Editing | null) => void;
}) {
  const { host, base, live } = o;
  const space = o.props().space;
  const ctx = base.getContext("2d", { alpha: false })!;
  const top = live.getContext("2d", { desynchronized: true })!;
  const undoStack: { before: Rec[]; after: Rec[] }[] = [];
  const redoStack: typeof undoStack = [];
  const lifted = new Set<string>();
  const touches = new Map<number, Pt>();
  /** When the pen was last on or just above the glass, and where the page was before a hand touched it. */
  let penAt = -Infinity;
  let beforeTouch: { at: number; view: typeof view } | null = null;
  const sorted = new WeakMap<Rec[], PElement[]>();

  let size = { w: 0, h: 0, dpr: 1 };
  let view = views.get(o.props().viewKey) ?? { x: 0, y: 0, scale: 0 };
  let tops: number[] = [];
  let total = 0;
  let action: Action | null = null;
  let activePointer = -1;
  let pinch: { d: number; mid: Pt; scale: number; x: number; y: number } | null = null;
  let selection: Selection | null = null;
  let editing: Editing | null = null;
  let hold: ReturnType<typeof setTimeout> | undefined;
  let spaceKey = false;
  let current = -1;
  let baseDirty = false, liveDirty = false, frame = 0;
  let pdf: typeof import("../lib/pdf.ts") | null = null;
  let hover: Pt | null = null;
  let dead = false;

  const pages = () => o.props().pages;
  const locked = () => !!o.props().readOnly || space.role === "view";
  const els = (page: string): PElement[] => {
    const list = space.list<El>("el", page);
    let s = sorted.get(list);
    if (!s) sorted.set(list, (s = [...list].sort((a, b) => a.data.z - b.data.z)));
    return s;
  };

  // Drawing

  const schedule = () => {
    if (!frame && !dead) frame = requestAnimationFrame(paint);
  };
  const redraw = () => { baseDirty = liveDirty = true; schedule(); };
  const redrawLive = () => { liveDirty = true; schedule(); };
  const drawOpts = { space: space.id, onReady: redraw, lifted };

  function paint() {
    frame = 0;
    if (baseDirty) paintBase();
    if (liveDirty || baseDirty) paintLive();
    baseDirty = liveDirty = false;
  }
  const toPage = (c: CanvasRenderingContext2D, i: number) => {
    const k = view.scale * size.dpr;
    c.setTransform(k, 0, 0, k, (-pages()[i].data.w / 2 - view.x) * k, (tops[i] - view.y) * k);
  };

  function paintBase() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#dde5e2";
    ctx.fillRect(0, 0, base.width, base.height);
    const hidden = action?.t === "erase" ? action.ids : (action?.t === "move" || action?.t === "scale") && selection ? selection.ids : undefined;
    const withEdit = editing?.id ? new Set([...(hidden ?? []), editing.id]) : hidden;
    pages().forEach((p, i) => {
      const vis: Box = {
        x: view.x + p.data.w / 2, y: view.y - tops[i], w: size.w / view.scale, h: size.h / view.scale,
      };
      if (vis.y > p.data.h || vis.y + vis.h < 0) return;
      toPage(ctx, i);
      ctx.fillStyle = "rgba(22,35,63,.13)";
      ctx.fillRect(1.5, 2.5, p.data.w, p.data.h);
      let back: CanvasImageSource | null = null;
      if (p.data.file) {
        if (pdf) back = pdf.backdrop(space.id, p.data.file, p.data.pdfPage!, view.scale * size.dpr, redraw);
        else void import("../lib/pdf.ts").then((m) => { pdf = m; redraw(); });
      }
      drawPage(ctx, p.data, els(p.id), view.scale * size.dpr, drawOpts, back, vis, withEdit);
    });
    placeOverlays();
    // The page under the middle of the screen is the current one.
    const mid = view.y + size.h / view.scale / 2;
    let n = tops.findLastIndex((t) => t <= mid);
    n = Math.max(0, n);
    if (n !== current) o.props().onPage?.((current = n));
  }

  function paintLive() {
    top.setTransform(1, 0, 0, 1, 0, 0);
    top.clearRect(0, 0, live.width, live.height);
    const px = 1 / view.scale;
    if (action && "page" in action) {
      const page = action.page;
      const i = pages().findIndex((p) => p.id === page.id);
      if (i < 0) return;
      toPage(top, i);
      if (action.t === "draw") {
        top.beginPath();
        top.rect(0, 0, page.data.w, page.data.h);
        top.save();
        top.clip();
        if (action.shape) drawEl(top, action.shape, drawOpts);
        else {
          if (action.stroke.tool === "marker") top.globalAlpha = 0.55;
          fillStroke(top, action.stroke, strokePath(action.ahead.length ? { ...action.stroke, p: [...action.stroke.p, ...action.ahead] } : action.stroke, false));
        }
        top.restore();
      } else if (action.t === "shape") drawEl(top, action.shape, drawOpts);
      else if (action.t === "erase") {
        for (const left of action.left.values()) for (const e of left) drawEl(top, e, drawOpts);
        top.beginPath();
        top.arc(action.at.x, action.at.y, tools.get().rubSize * px, 0, Math.PI * 2);
        top.fillStyle = "rgba(255,255,255,.7)";
        top.strokeStyle = "#16233f";
        top.lineWidth = px;
        top.fill();
        top.stroke();
      } else if (action.t === "lasso") {
        top.beginPath();
        action.pts.forEach(([x, y], n) => (n ? top.lineTo(x, y) : top.moveTo(x, y)));
        top.setLineDash([6 * px, 5 * px]);
        top.lineWidth = 1.5 * px;
        top.strokeStyle = "#2456c4";
        top.stroke();
        top.setLineDash([]);
      } else if (action.t === "box") {
        const b = boxFrom(action.from, action.to);
        top.fillStyle = action.tool === "tape" ? tools.get().tape : "rgba(255,225,77,.35)";
        top.fillRect(b.x, b.y, b.w, b.h);
        top.strokeStyle = "#16233f";
        top.lineWidth = 1.5 * px;
        if (action.tool === "cut") top.setLineDash([7 * px, 5 * px]);
        top.strokeRect(b.x, b.y, b.w, b.h);
        top.setLineDash([]);
      }
    }
    if (selection) {
      const i = pages().findIndex((p) => p.id === selection!.page);
      if (i >= 0) {
        toPage(top, i);
        const { box } = selection;
        let b = box;
        if (action?.t === "move" || action?.t === "scale") {
          const [dx, dy, k] = action.t === "move" ? [action.dx, action.dy, 1] : [0, 0, action.k];
          b = { x: box.x + dx, y: box.y + dy, w: box.w * k, h: box.h * k };
          top.save();
          top.translate(box.x + dx, box.y + dy);
          top.scale(k, k);
          top.translate(-box.x, -box.y);
          for (const e of els(selection.page)) if (selection.ids.has(e.id)) drawEl(top, e.data, drawOpts, e.id);
          top.restore();
        }
        top.strokeStyle = "#2456c4";
        top.lineWidth = 1.5 * px;
        top.setLineDash([5 * px, 4 * px]);
        top.strokeRect(b.x, b.y, b.w, b.h);
        top.setLineDash([]);
        top.fillStyle = "#fff";
        top.beginPath();
        top.arc(b.x + b.w, b.y + b.h, (HANDLE - 2) * px, 0, Math.PI * 2);
        top.fill();
        top.stroke();
      }
    }
    const now = Date.now();
    for (const c of space.cursors.values()) {
      if (now - c.at > 5000) continue;
      const i = pages().findIndex((p) => p.id === c.page);
      if (i < 0) continue;
      toPage(top, i);
      top.fillStyle = peerColor(c.userId);
      top.beginPath();
      top.arc(c.x, c.y, 5 * px, 0, Math.PI * 2);
      top.fill();
      top.font = `600 ${13 * px}px ${FONT}`;
      const w = top.measureText(c.name).width;
      top.beginPath();
      top.roundRect(c.x + 8 * px, c.y + 6 * px, w + 12 * px, 21 * px, 5 * px);
      top.fill();
      top.fillStyle = "#fff";
      top.fillText(c.name, c.x + 14 * px, c.y + 21 * px);
    }
  }

  // View

  function layout() {
    tops = [];
    let y = 0;
    for (const p of pages()) {
      tops.push(y);
      y += p.data.h + GAP;
    }
    total = y - GAP;
    if (!view.scale && size.w && pages().length) fit();
    if (selection && !pages().some((p) => p.id === selection!.page)) o.setSelection(null);
    clampView();
    redraw();
  }
  const widest = () => Math.max(1, ...pages().map((p) => p.data.w));
  function clampView() {
    if (!view.scale) return;
    const vw = size.w / view.scale, vh = size.h / view.scale, half = widest() / 2;
    const room = Math.max(0, half + 40 - vw / 2);
    view.x = Math.max(-room, Math.min(room, view.x + vw / 2)) - vw / 2;
    const top = above() / view.scale, spare = vh - total - top - 128 / view.scale;
    view.y = spare >= 0 ? -top - spare / 2 : Math.max(-top, Math.min(total + 128 / view.scale - vh * 0.6, view.y));
    views.set(o.props().viewKey, { ...view });
  }
  /** Room to leave above a page. The tools sit there, except on phones, where they are at the bottom. */
  const above = () => (innerWidth <= 760 ? 16 : 128);
  function fit() {
    const first = !view.scale;
    const k = Math.min((size.w - (size.w < 700 ? 16 : 72)) / widest(), 1.35);
    const y = first ? -above() / k : view.y;
    view = { scale: k, x: -size.w / k / 2, y };
    clampView();
    redraw();
  }
  function zoomAt(k: number, at: Pt) {
    const scale = Math.max(0.2, Math.min(6, view.scale * k));
    const w = { x: view.x + at.x / view.scale, y: view.y + at.y / view.scale };
    view = { scale, x: w.x - at.x / scale, y: w.y - at.y / scale };
    clampView();
    redraw();
  }
  function resize() {
    const r = host.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const keep = view.scale ? view.x + size.w / view.scale / 2 : 0;
    size = { w: r.width, h: r.height, dpr: Math.min(devicePixelRatio || 1, 2.5) };
    for (const c of [base, live]) {
      c.width = Math.round(size.w * size.dpr);
      c.height = Math.round(size.h * size.dpr);
    }
    if (view.scale) view.x = keep - size.w / view.scale / 2;
    layout();
    if (frame) cancelAnimationFrame(frame);
    paint();
  }

  const local = (e: { clientX: number; clientY: number }): Pt => {
    const r = live.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  function locate(s: Pt): { page: Page; i: number; x: number; y: number } | null {
    const wx = view.x + s.x / view.scale, wy = view.y + s.y / view.scale;
    const i = pages().findIndex((p, n) => wy >= tops[n] - GAP / 2 && wy < tops[n] + p.data.h + GAP / 2);
    return i < 0 ? null : { page: pages()[i], i, x: wx + pages()[i].data.w / 2, y: wy - tops[i] };
  }
  /** Where the pointer is on a given page, even once it has slid off the edge. */
  function on(page: Page, s: Pt): Pt {
    const i = Math.max(0, pages().findIndex((p) => p.id === page.id));
    return { x: view.x + s.x / view.scale + page.data.w / 2, y: view.y + s.y / view.scale - tops[i] };
  }

  function placeOverlays() {
    if (selection && o.bar.current) {
      const i = pages().findIndex((p) => p.id === selection!.page);
      if (i >= 0) {
        const x = (selection.box.x + selection.box.w / 2 - pages()[i].data.w / 2 - view.x) * view.scale;
        const y = (tops[i] + selection.box.y - view.y) * view.scale - 58;
        const half = o.bar.current.offsetWidth / 2 + 8;
        o.bar.current.style.transform = `translate(${Math.max(half, Math.min(size.w - half, x))}px, ${Math.max(76, Math.min(size.h - 60, y))}px) translateX(-50%)`;
        o.bar.current.style.visibility = action ? "hidden" : "visible";
      }
    }
    if (editing && o.field.current) {
      const i = pages().findIndex((p) => p.id === editing!.page);
      if (i < 0) return;
      const s = o.field.current.style;
      s.left = (editing.x - pages()[i].data.w / 2 - view.x) * view.scale + "px";
      s.top = (tops[i] + editing.y - view.y) * view.scale + "px";
      s.width = editing.w * view.scale + "px";
      s.fontSize = editing.size * view.scale + "px";
      s.lineHeight = String(LINE);
      s.color = editing.c;
      growField();
    }
  }
  function growField() {
    const f = o.field.current;
    if (!f) return;
    f.style.height = "0";
    f.style.height = f.scrollHeight + 2 + "px";
  }

  // Changes

  const history = () => o.props().onHistory?.(undoStack.length > 0, redoStack.length > 0);
  function commit(drafts: Draft[]) {
    if (!drafts.length || locked()) return;
    const before = drafts.map((d) => space.recs.get(d.id) ?? ({ ...d, del: 1, data: {}, rev: 0 } as Rec));
    const after = space.put(...drafts);
    undoStack.push({ before, after });
    if (undoStack.length > 200) undoStack.shift();
    redoStack.length = 0;
    history();
  }
  function replay(from: typeof undoStack, to: typeof undoStack, side: "before" | "after") {
    const step = from.pop();
    if (!step || locked()) return;
    o.setSelection(null);
    space.put(...step[side].map(({ rev: _r, ...d }) => d));
    to.push(step);
    history();
  }
  const el = (page: string, data: El, id = newId()): Draft => ({ id, kind: "el", parent: page, data });
  const dropped = (r: PElement): Draft => ({ id: r.id, kind: "el", parent: r.parent, del: 1, data: {} });
  const picked = () => (selection ? els(selection.page).filter((e) => selection!.ids.has(e.id)) : []);

  function select(page: string, ids: string[]) {
    const chosen = els(page).filter((e) => ids.includes(e.id));
    o.setSelection(chosen.length ? { page, ids: new Set(ids), box: union(chosen.map((e) => boxOf(e.data))) } : null);
  }
  function recolour(c: string) {
    const list = picked().filter((e) => e.data.t !== "image");
    commit(list.map((e) => el(e.parent, { ...e.data, c } as El, e.id)));
  }
  function duplicate() {
    if (!selection) return;
    const copies = picked().map((e) => el(e.parent, { ...transform(e.data, 24, 24), z: nextRev() }));
    commit(copies);
    select(selection.page, copies.map((c) => c.id));
  }
  function removeSelection() {
    commit(picked().map(dropped));
    o.setSelection(null);
  }
  async function cut(page: Page, b: Box) {
    const pad = 6;
    const x = Math.max(0, b.x - pad), y = Math.max(0, b.y - pad);
    const box = { x, y, w: Math.min(page.data.w - x, b.w + pad * 2), h: Math.min(page.data.h - y, b.h + pad * 2) };
    const canvas = await pageToCanvas(space.id, page.data, els(page.id), Math.min(2, 1600 / box.w), box);
    o.props().onCut?.(canvas.toDataURL("image/webp", 0.86), page, "");
  }
  function cutSelection() {
    const page = pages().find((p) => p.id === selection?.page);
    if (page && selection) void cut(page, selection.box);
    o.setSelection(null);
  }

  function commitText() {
    const e = editing, f = o.field.current;
    if (!e || !f) return;
    const text = f.value.replace(/\s+$/, "");
    editing = null;
    o.setEditing(null);
    const old = e.id ? space.get<Text>(e.id) : undefined;
    if (!text) {
      if (old) commit([dropped(old as PElement)]);
    } else if (text !== old?.data.text) {
      ctx.save();
      ctx.font = `${e.size}px ${FONT}`;
      const h = wrap(ctx, text, e.w).length * e.size * LINE;
      ctx.restore();
      commit([el(e.page, { t: "text", x: e.x, y: e.y, w: e.w, h, size: e.size, c: e.c, text, z: old?.data.z ?? nextRev() }, e.id)]);
    }
    redraw();
  }
  function editText(at: { page: Page; x: number; y: number }) {
    const hit = els(at.page.id).findLast((e) => e.data.t === "text" && contains(boxOf(e.data), at.x, at.y)) as Rec<Text> | undefined;
    if (hit) {
      const { x, y, w, size: s, c, text } = hit.data;
      o.setEditing({ page: at.page.id, id: hit.id, x, y, w, size: s, c, text });
    } else {
      const t = tools.get();
      o.setEditing({
        page: at.page.id, x: Math.round(at.x), y: Math.round(at.y - t.textSize * 0.7),
        w: Math.max(140, Math.min(420, at.page.data.w - at.x - 24)), size: t.textSize, c: tools.pen().c, text: "",
      });
    }
  }

  // Pointers

  function begin(e: PointerEvent, s: Pt) {
    const t = tools.get();
    const at = locate(s);
    const eraserEnd = e.pointerType === "pen" && (e.buttons & 32 || e.buttons & 2);
    const tool = eraserEnd ? "eraser" : t.tool;
    if (tool === "hand" || locked()) return startPan(s);

    if (selection) {
      const page = pages().find((p) => p.id === selection!.page);
      if (page && tool === "lasso") {
        const p = on(page, s), b = selection.box;
        if (Math.hypot(p.x - b.x - b.w, p.y - b.y - b.h) * view.scale < HANDLE * 2.2) {
          action = { t: "scale", from: p, k: 1 };
          return redraw();
        }
        if (contains(b, p.x, p.y)) {
          action = { t: "move", from: p, dx: 0, dy: 0 };
          return redraw();
        }
      }
      o.setSelection(null);
    }
    if (!at) return startPan(s);
    if (tool === "pen" || tool === "marker") {
      const { c, w } = tool === "pen" ? tools.pen() : t.marker, kind = tools.pen().kind;
      action = { t: "draw", page: at.page, ahead: [], stroke: tool === "pen" && kind !== "brush"
        ? { t: "stroke", tool, nib: kind, c, w, p: [], z: nextRev() }
        : { t: "stroke", tool, c, w: tool === "pen" ? w * BRUSH : w, p: [], z: nextRev() } };
      addPoint(e, s);
    } else if (tool === "shape") {
      const { c, w } = tools.pen();
      action = { t: "shape", page: at.page, from: at, shape: { t: "shape", s: t.shape, c, w: w * SHAPE, p: [at.x, at.y, at.x, at.y], z: nextRev() } };
    } else if (tool === "eraser") {
      action = { t: "erase", page: at.page, ids: new Set(), at, left: new Map() };
      eraseAt(s);
    } else if (tool === "sticker") {
      const size = 44;
      commit([el(at.page.id, { t: "text", x: at.x - size * 0.68, y: at.y - size * 0.7, w: size * 1.5, h: size * LINE, size, c: INKS[0], text: t.sticker, z: nextRev() })]);
    } else if (tool === "lasso") action = { t: "lasso", page: at.page, pts: [[at.x, at.y]] };
    else if (tool === "tape" || tool === "cut") action = { t: "box", page: at.page, from: at, to: at, tool };
    redrawLive();
  }
  const startPan = (s: Pt) => {
    action = { t: "pan", from: s, view: { x: view.x, y: view.y }, start: s, at: Date.now() };
  };

  function addPoint(e: PointerEvent, s: Pt) {
    if (action?.t !== "draw") return;
    const p = on(action.page, s);
    const pressure = e.pointerType === "pen" && e.pressure ? soften(e.pressure, tools.get().pressure) : 0.5;
    const arr = action.stroke.p;
    const n = arr.length;
    const far = n < 3 || Math.hypot(p.x - arr[n - 3], p.y - arr[n - 2]) * view.scale > 0.5;
    if (far) arr.push(Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100, Math.round(pressure * 100) / 100);
  }
  /** Draws the tip where the pen is about to be, to hide the screen's delay. Never saved. */
  function lookAhead(e: PointerEvent) {
    if (action?.t !== "draw") return;
    const page = action.page, last = action.stroke.p.at(-1) ?? 0.5;
    action.ahead = e.pointerType !== "pen" ? [] : (e.getPredictedEvents?.() ?? [])
      .filter((q) => q.timeStamp - e.timeStamp <= 17)
      .flatMap((q) => { const at = on(page, local(q)); return [at.x, at.y, last]; });
  }
  /** Holding still at the end of a stroke tidies it into a shape. */
  let holdAt: Pt = { x: 0, y: 0 };
  function armHold(s: Pt) {
    if (action?.t !== "draw" || action.stroke.tool !== "pen" || action.shape || !tools.get().tidy) return;
    if (hold && Math.hypot(s.x - holdAt.x, s.y - holdAt.y) < 4) return;
    clearTimeout(hold);
    holdAt = s;
    hold = setTimeout(() => {
      hold = undefined;
      if (action?.t !== "draw") return;
      const found = recognise(action.stroke.p);
      if (!found) return;
      const { c, w, z } = { ...action.stroke, w: tools.pen().w * SHAPE };
      action.shape = { t: "shape", ...found, c, w, z };
      navigator.vibrate?.(8);
      redrawLive();
    }, 480);
  }
  function eraseAt(s: Pt) {
    if (action?.t !== "erase") return;
    const t = tools.get(), r = t.rubSize / view.scale;
    const from = action.at, to = on(action.page, s);
    action.at = to;
    // A quick flick skips ahead between samples; rub along the whole way.
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / r));
    let changed = false;
    for (let i = 1; i <= steps; i++) {
      const x = from.x + ((to.x - from.x) * i) / steps, y = from.y + ((to.y - from.y) * i) / steps;
      for (const { id, data: d } of els(action.page.id)) {
        // Pictures and tape need the lasso, so a slip does not remove them.
        if (d.t === "image" || d.t === "tape" || (t.rubMarkerOnly && !(d.t === "stroke" && d.tool === "marker"))) continue;
        const left = action.left.get(id);
        if (action.ids.has(id) && !left) continue;
        if (!left && !hits(d, x, y, r)) continue;
        if (t.rubPart) {
          if (d.t === "text") continue;
          const now = (left ?? asStrokes(d)).flatMap((e) => {
            const parts = rubLine(e.p, e.w, x, y, r);
            return parts[0] === e.p ? [e] : parts.map((p) => ({ ...e, p }));
          });
          action.left.set(id, now);
        }
        if (!action.ids.has(id)) { action.ids.add(id); changed = true; }
      }
    }
    if (changed) redraw();
    else redrawLive();
  }

  function step(e: PointerEvent) {
    const s = local(e);
    if (!action) return;
    switch (action.t) {
      case "draw":
        if (!action.shape) for (const c of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) addPoint(c, local(c));
        lookAhead(e);
        armHold(s);
        break;
      case "shape": {
        const p = on(action.page, s);
        action.shape = { ...action.shape, p: dragged(action.shape.s, action.from.x, action.from.y, p.x, p.y, e.shiftKey) };
        break;
      }
      case "erase":
        for (const c of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) eraseAt(local(c));
        break;
      case "lasso": {
        const p = on(action.page, s);
        action.pts.push([p.x, p.y]);
        break;
      }
      case "move": {
        const p = on(pages().find((q) => q.id === selection!.page)!, s);
        action.dx = p.x - action.from.x;
        action.dy = p.y - action.from.y;
        break;
      }
      case "scale": {
        const p = on(pages().find((q) => q.id === selection!.page)!, s);
        const b = selection!.box;
        action.k = Math.max(0.15, Math.hypot(Math.max(1, p.x - b.x), Math.max(1, p.y - b.y)) / Math.hypot(b.w, b.h));
        break;
      }
      case "box":
        action.to = on(action.page, s);
        break;
      case "pan":
        if (action.hold) {
          if (action.hold === "still" || Math.hypot(s.x - action.from.x, s.y - action.from.y) < SLOP) return;
          action.hold = undefined;
          action.from = s;
        }
        view.x = action.view.x - (s.x - action.from.x) / view.scale;
        view.y = action.view.y - (s.y - action.from.y) / view.scale;
        clampView();
        return redraw();
    }
    redrawLive();
  }

  function finish(e: PointerEvent) {
    clearTimeout(hold);
    hold = undefined;
    const a = action;
    action = null;
    if (!a) return;
    const s = local(e);
    if (a.t === "draw") {
      const rubbed = !a.shape && a.stroke.tool === "pen" && tools.get().scribble && isScribble(a.stroke.p)
        ? els(a.page.id).filter((r) => covered(r.data, a.stroke.p)) : [];
      if (rubbed.length) commit(rubbed.map(dropped));
      else if (a.shape) commit([el(a.page.id, a.shape)]);
      else if (a.stroke.p.length) commit([el(a.page.id, a.stroke)]);
    } else if (a.t === "shape") {
      const [x1, y1, x2, y2] = a.shape.p;
      if (Math.hypot(x2 - x1, y2 - y1) * view.scale > 8) commit([el(a.page.id, a.shape)]);
    } else if (a.t === "erase") {
      const gone = els(a.page.id).filter((r) => a.ids.has(r.id)).map(dropped);
      commit([...gone, ...[...a.left.values()].flat().map((e) => el(a.page.id, e))]);
    } else if (a.t === "lasso") {
      const small = a.pts.length < 6 || boundsOf(a.pts) * view.scale < 12;
      const [x, y] = a.pts[0];
      const { pick } = tools.get();
      const list = els(a.page.id).filter(({ data: d }) => pick[d.t === "stroke" ? d.tool : "rest"]);
      const ids = small
        ? list.filter((r) => hits(r.data, x, y, 6 / view.scale)).slice(-1).map((r) => r.id)
        : list.filter((r) => lassoed(r.data, a.pts)).map((r) => r.id);
      select(a.page.id, ids);
    } else if ((a.t === "move" || a.t === "scale") && selection) {
      const { page, ids, box } = selection;
      const moved = picked().map((r) => el(page, a.t === "move" ? transform(r.data, a.dx, a.dy) : transform(r.data, 0, 0, a.k, box.x, box.y), r.id));
      const still = a.t === "move" ? Math.hypot(a.dx, a.dy) * view.scale < 2 : Math.abs(a.k - 1) < 0.01;
      if (!still) {
        commit(moved);
        select(page, [...ids]);
      }
    } else if (a.t === "box") {
      const b = boxFrom(a.from, a.to);
      if (b.w * view.scale < 8 || b.h * view.scale < 8) {
        if (a.tool === "tape") tapTape(s);
      } else if (a.tool === "tape") {
        const tape: Tape = { t: "tape", ...b, c: tools.get().tape, z: nextRev() };
        commit([el(a.page.id, tape)]);
      } else void cut(a.page, b);
    } else if (a.t === "pan" && Math.hypot(s.x - a.start.x, s.y - a.start.y) < 8 && Date.now() - a.at < 350) tapTape(s);
    redraw();
  }
  function tapTape(s: Pt) {
    const at = locate(s);
    const hit = at && els(at.page.id).findLast((e) => e.data.t === "tape" && contains(boxOf(e.data), at.x, at.y));
    if (!hit) return;
    if (!lifted.delete(hit.id)) lifted.add(hit.id);
    redraw();
  }
  const cancel = () => {
    clearTimeout(hold);
    hold = undefined;
    action = null;
    activePointer = -1;
    redraw();
  };

  function down(e: PointerEvent) {
    e.preventDefault();
    if (editing) return o.field.current?.blur();
    const s = local(e);
    try { live.setPointerCapture(e.pointerId); } catch { /* the pointer already lifted */ }
    if (e.pointerType === "touch") {
      if (activePointer >= 0 && !touches.size) return;
      // While someone is writing, a touch is the side of their hand. It is ignored until it lifts.
      if (performance.now() - penAt < WRITING || (tools.get().penSeen && Math.max(e.width, e.height) > PALM)) return;
      if (!touches.size) beforeTouch = { at: performance.now(), view: { ...view } };
      touches.set(e.pointerId, s);
      if (touches.size === 2) {
        cancel();
        const [a, b] = [...touches.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, ...view };
        return;
      }
      if (touches.size > 2) return;
      activePointer = e.pointerId;
      const { finger, fingerScroll, tool } = tools.get();
      if (!finger) {
        startPan(s);
        if (tool !== "hand" && !locked() && action?.t === "pan") action.hold = fingerScroll ? "slop" : "still";
        return;
      }
      if (tools.get().tool === "text" && !locked()) return;
      return begin(e, s);
    }
    if (e.pointerType === "pen") {
      tools.sawPen();
      // The hand often lands just before the pen. Put back whatever it moved.
      if (touches.size && beforeTouch && performance.now() - beforeTouch.at < 1500) view = beforeTouch.view;
      penAt = performance.now();
      if (action) cancel();
      touches.clear();
      pinch = null;
    } else if (activePointer >= 0) return;
    activePointer = e.pointerId;
    if (e.pointerType === "mouse" && (e.button === 1 || spaceKey)) return startPan(s);
    if (e.button === 2 && e.pointerType === "mouse") return;
    if (tools.get().tool === "text" && !locked()) return;
    begin(e, s);
  }
  let sent = 0;
  function move(e: PointerEvent) {
    const s = local(e);
    if (e.pointerType === "pen") penAt = performance.now();
    if (e.pointerType === "touch" && touches.has(e.pointerId)) touches.set(e.pointerId, s);
    if (pinch && touches.size >= 2) {
      const [a, b] = [...touches.values()];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const scale = Math.max(0.2, Math.min(6, (pinch.scale * Math.hypot(a.x - b.x, a.y - b.y)) / Math.max(20, pinch.d)));
      view = {
        scale,
        x: pinch.x + pinch.mid.x / pinch.scale - mid.x / scale,
        y: pinch.y + pinch.mid.y / pinch.scale - mid.y / scale,
      };
      clampView();
      return redraw();
    }
    if (space.peers.length && Date.now() - sent > 70 && (e.pointerType !== "touch" || action)) {
      const at = locate(s);
      if (at) {
        sent = Date.now();
        space.cursor(at.page.id, at.x, at.y);
      }
    }
    hover = s;
    if (e.pointerId === activePointer) step(e);
  }
  function up(e: PointerEvent) {
    if (e.pointerType === "pen") penAt = performance.now();
    const touch = touches.delete(e.pointerId);
    if (touch && pinch) {
      if (touches.size < 2) {
        pinch = null;
        // Keep panning smoothly with the finger that is still down.
        const [rest] = touches;
        if (rest) {
          activePointer = rest[0];
          startPan(rest[1]);
        }
      }
      return;
    }
    if (e.pointerId !== activePointer) return;
    activePointer = -1;
    if (e.type === "pointercancel") return cancel();
    if (!action && tools.get().tool === "text" && !locked()) {
      const at = locate(local(e));
      if (at) editText(at);
      return;
    }
    finish(e);
  }
  function wheel(e: WheelEvent) {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) return zoomAt(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.008)), local(e));
    const k = e.deltaMode ? 18 : 1;
    view.x += ((e.shiftKey ? e.deltaY : e.deltaX) * k) / view.scale;
    view.y += ((e.shiftKey ? 0 : e.deltaY) * k) / view.scale;
    clampView();
    redraw();
  }
  function key(e: KeyboardEvent) {
    const typing = (e.target as HTMLElement).closest?.("input, textarea, select, [contenteditable], dialog");
    if (typing) return;
    if (e.type === "keyup") {
      if (e.code === "Space") spaceKey = false;
      return;
    }
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (mod && k === "z") { e.preventDefault(); e.shiftKey ? api.redo() : api.undo(); }
    else if (mod && k === "y") { e.preventDefault(); api.redo(); }
    else if (mod && k === "d" && selection) { e.preventDefault(); duplicate(); }
    else if (mod && (k === "=" || k === "+")) { e.preventDefault(); api.zoom(1.2); }
    else if (mod && k === "-") { e.preventDefault(); api.zoom(1 / 1.2); }
    else if (mod && k === "0") { e.preventDefault(); fit(); }
    else if (mod) return;
    else if (e.code === "Space" && !(e.target as HTMLElement).closest?.("button, a")) { e.preventDefault(); spaceKey = true; }
    else if ((k === "delete" || k === "backspace") && selection) removeSelection();
    else if (k === "escape") o.setSelection(null);
    else {
      const t = ({ p: "pen", h: "marker", e: "eraser", l: "lasso", s: "shape", k: "sticker", t: "text", c: "tape", q: "cut", v: "hand" } as const)[k as "p"];
      if (t && !e.repeat && (t as string !== "cut" || o.props().onCut)) tools.set({ tool: t });
    }
  }
  const stopTouch = (e: TouchEvent) => e.preventDefault();

  const api = {
    layout, fit, recolour, duplicate, removeSelection, cutSelection, commitText, growField,
    undo: () => replay(undoStack, redoStack, "before"),
    redo: () => replay(redoStack, undoStack, "after"),
    zoom: (k: number) => zoomAt(k, { x: size.w / 2, y: size.h / 2 }),
    goTo(i: number) {
      if (tops[i] === undefined) return;
      view.y = tops[i] - above() / view.scale;
      clampView();
      redraw();
    },
    center() {
      const at = locate(hover ?? { x: size.w / 2, y: size.h / 2 }) ?? locate({ x: size.w / 2, y: size.h / 2 });
      const i = Math.max(0, current);
      return at ? { page: at.page, x: at.x, y: at.y } : pages()[i] ? { page: pages()[i], x: 100, y: 100 } : null;
    },
    overlaysChanged(s: Selection | null, e: Editing | null) {
      selection = s;
      editing = e;
      redraw();
    },
    destroy() {
      dead = true;
      cancelAnimationFrame(frame);
      clearTimeout(hold);
      off.abort();
      ro.disconnect();
      unwatch();
      unsub();
    },
  };

  const off = new AbortController();
  const { signal } = off;
  live.addEventListener("pointerdown", down, { signal });
  live.addEventListener("pointermove", move, { signal });
  live.addEventListener("pointerup", up, { signal });
  live.addEventListener("pointercancel", up, { signal });
  live.addEventListener("wheel", wheel, { signal, passive: false });
  live.addEventListener("touchstart", stopTouch, { signal, passive: false });
  live.addEventListener("touchmove", stopTouch, { signal, passive: false });
  live.addEventListener("contextmenu", (e) => e.preventDefault(), { signal });
  addEventListener("keydown", key, { signal });
  addEventListener("keyup", key, { signal });
  document.fonts?.addEventListener?.("loadingdone", redraw, { signal });

  const unwatch = space.watch((recs) => {
    if (recs.some((r) => r.kind === "el")) redraw();
    if (selection && recs.some((r) => selection!.ids.has(r.id))) {
      const s = selection;
      queueMicrotask(() => { if (selection === s) select(s.page, [...s.ids]); });
    }
  });
  let fade: ReturnType<typeof setTimeout> | undefined;
  const unsub = space.subscribe(() => {
    if (!space.cursors.size) return;
    redrawLive();
    clearTimeout(fade);
    fade = setTimeout(redrawLive, 5100);
  });
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  history();
  return api;
}

const boxFrom = (a: Pt, b: Pt): Box => ({
  x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y),
});
const boundsOf = (pts: [number, number][]) => {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
};
