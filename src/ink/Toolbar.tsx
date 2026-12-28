import { Eraser, EyeOff, Hand, Highlighter, Lasso, PenLine, Scissors, Shapes, SlidersHorizontal, Type } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Dialog } from "../ui/ui.tsx";
import { outline } from "./geometry.ts";
import { soften, type Pressure } from "./pressure.ts";
import { strokePath } from "./render.ts";
import type { ShapeKind } from "./types.ts";
import { INKS, MARKER_WIDTHS, MARKERS, PEN_WIDTHS, tools, useTools, type PenKind, type Tool } from "./tools.ts";

const TOOLS: { id: Tool; name: string; key: string; icon: ReactNode }[] = [
  { id: "pen", name: "Pen", key: "P", icon: <PenLine /> },
  { id: "marker", name: "Highlighter", key: "H", icon: <Highlighter /> },
  { id: "eraser", name: "Eraser", key: "E", icon: <Eraser /> },
  { id: "lasso", name: "Lasso", key: "L", icon: <Lasso /> },
  { id: "shape", name: "Shapes", key: "S", icon: <Shapes /> },
  { id: "text", name: "Text", key: "T", icon: <Type /> },
  { id: "tape", name: "Tape: cover something, tap to reveal", key: "C", icon: <EyeOff /> },
  { id: "cut", name: "Cut out a problem", key: "Q", icon: <Scissors /> },
  { id: "hand", name: "Move and read", key: "V", icon: <Hand /> },
];

export function Toolbar({ cut, extra }: { cut?: boolean; extra?: ReactNode }) {
  const t = useTools();
  const [settings, setSettings] = useState(false);
  const [picking, setPicking] = useState(false);
  const inking = t.tool === "pen" || t.tool === "marker" || t.tool === "shape";
  const colors = t.tool === "marker" ? MARKERS : INKS;
  const widths = t.tool === "marker" ? MARKER_WIDTHS : PEN_WIDTHS;
  return (
    <div className="toolbar" role="toolbar" aria-label="Writing tools">
      <div className="tools">
        {TOOLS.filter((x) => cut || x.id !== "cut").map((x) => (
          <button key={x.id} className="icon" aria-pressed={t.tool === x.id} aria-label={x.name} title={`${x.name} (${x.key})`} onClick={() => { tools.set({ tool: x.id }); if (x.id === "shape") setPicking(true); }}>
            {x.icon}
          </button>
        ))}
      </div>
      {(inking || t.tool === "text") && (
        <div className="tools">
          {colors.map((c) => {
            const kind = t.tool === "marker" ? "marker" : "pen";
            return <button key={c} className="swatch" aria-pressed={t[kind].c === c} aria-label={"Colour " + c} style={{ background: c }} onClick={() => tools.set({ [kind]: { ...t[kind], c } })} />;
          })}
        </div>
      )}
      {inking && (
        <div className="tools">
          {widths.map((w, i) => {
            const kind = t.tool === "marker" ? "marker" : "pen";
            return (
              <button key={w} className="icon width" aria-pressed={t[kind].w === w} aria-label={["Fine", "Medium", "Broad"][i]} onClick={() => tools.set({ [kind]: { ...t[kind], w } })}>
                <i style={{ height: [2, 4, 8][i] }} />
              </button>
            );
          })}
        </div>
      )}
      {t.tool === "text" && (
        <div className="tools">
          {[16, 20, 30].map((s) => (
            <button key={s} className="icon" aria-pressed={t.textSize === s} aria-label={`Text size ${s}`} onClick={() => tools.set({ textSize: s })}>
              <span style={{ fontSize: 10 + s / 3, fontWeight: 600 }}>A</span>
            </button>
          ))}
        </div>
      )}
      <div className="tools">
        <button className="icon" aria-label="Pen settings" title="Pen settings" onClick={() => setSettings(true)}><SlidersHorizontal /></button>
      </div>
      {extra}
      {picking && <ShapePicker onClose={() => setPicking(false)} />}
      {settings && <PenSettings onClose={() => setSettings(false)} />}
    </div>
  );
}

const LEVELS: { id: Pressure; name: string; note: string }[] = [
  { id: "off", name: "Off", note: "Every line the same width" },
  { id: "low", name: "Low", note: "A slight change" },
  { id: "medium", name: "Medium", note: "Press harder for thicker" },
  { id: "high", name: "High", note: "The most change" },
];

const KINDS: { id: PenKind; name: string; note: string }[] = [
  { id: "ball", name: "Ballpoint", note: "Crisp and even, for everyday writing" },
  { id: "fountain", name: "Fountain pen", note: "Broad one way, fine the other" },
  { id: "brush", name: "Brush pen", note: "Soft and rounded" },
];

function PenSettings({ onClose }: { onClose: () => void }) {
  const t = useTools();
  return (
    <Dialog title="Pen settings" onClose={onClose}>
      <div className="levels" role="radiogroup" aria-label="Pen type">
        <h3>Pen type</h3>
        {KINDS.map((k) => (
          <button key={k.id} type="button" role="radio" aria-checked={t.penKind === k.id} aria-label={k.name} onClick={() => tools.set({ penKind: k.id })}>
            <span>{k.name}<small>{k.note}</small></span>
            <Sample kind={k.id} level={t.pressure} />
          </button>
        ))}
      </div>
      <div className="levels" role="radiogroup" aria-label="Pressure sensitivity">
        <h3>Pressure sensitivity</h3>
        {LEVELS.map((l) => (
          <button key={l.id} type="button" role="radio" aria-checked={t.pressure === l.id} aria-label={l.name} onClick={() => tools.set({ pressure: l.id })}>
            <span>{l.name}<small>{l.note}</small></span>
            <Sample kind={t.penKind} level={l.id} />
          </button>
        ))}
      </div>
      <p className="hint">Changes new writing on this device. Ink already on the page stays as it is.</p>
      <label className="check-row">
        <input type="checkbox" checked={t.finger} onChange={(e) => tools.set({ finger: e.target.checked })} />
        <span>Draw with finger<small>When off, fingers only move the page.</small></span>
      </label>
      <label className="check-row">
        <input type="checkbox" checked={t.tidy} onChange={(e) => tools.set({ tidy: e.target.checked })} />
        <span>Hold to tidy shapes<small>Pause at the end of a line or circle to straighten it.</small></span>
      </label>
    </Dialog>
  );
}

/** The same light-to-heavy loops each time, drawn by the real pen. */
function Sample({ kind, level }: { kind: PenKind; level: Pressure }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!, x = c.getContext("2d")!;
    const p = Array.from({ length: 120 }, (_, i) => {
      const a = i / 5.2;
      return [14 + i * 0.95 - Math.sin(a) * 9, 22 - Math.cos(a) * 11, soften(0.08 + 0.87 * Math.sin((i / 119) * Math.PI) ** 2, level)];
    }).flat();
    x.setTransform(2, 0, 0, 2, 0, 0);
    x.clearRect(0, 0, 146, 44);
    x.fillStyle = INKS[0];
    x.fill(strokePath(kind === "brush" ? { tool: "pen", w: 4.6, p } : { tool: "pen", nib: kind, w: 2.8, p }));
  }, [kind, level]);
  return <canvas ref={ref} width={292} height={88} aria-hidden="true" />;
}

const SHAPES: { title: string; items: [ShapeKind, string][] }[] = [
  { title: "Lines", items: [["line", "Line"], ["dash", "Dashed line"], ["arrow", "Arrow"], ["arrows", "Double arrow"]] },
  { title: "Shapes", items: [
    ["rect", "Rectangle"], ["round", "Rounded box"], ["oval", "Circle"], ["tri", "Triangle"],
    ["right", "Right triangle"], ["diamond", "Diamond"], ["para", "Parallelogram"], ["trap", "Trapezium"],
    ["pent", "Pentagon"], ["hex", "Hexagon"], ["star", "Star"],
  ] },
  { title: "Diagrams", items: [["axes", "Graph axes"], ["cylinder", "Cylinder"]] },
];

function ShapePicker({ onClose }: { onClose: () => void }) {
  const t = useTools();
  return (
    <Dialog title="Shapes" onClose={onClose}>
      {SHAPES.map((g) => (
        <section key={g.title}>
          <h3>{g.title}</h3>
          <div className="shapes" role="radiogroup" aria-label={g.title}>
            {g.items.map(([id, name]) => (
              <button key={id} type="button" role="radio" aria-checked={t.shape === id} onClick={() => { tools.set({ tool: "shape", shape: id }); onClose(); }}>
                <svg viewBox="0 0 60 44" aria-hidden="true">
                  {outline({ s: id, w: 1, p: ["line", "dash", "arrow", "arrows"].includes(id) ? [9, 36, 51, 8] : id === "oval" ? [12, 4, 48, 40] : [7, 5, 53, 39] })
                    .map((l, i) => <polyline key={i} points={l.join(" ")} strokeDasharray={id === "dash" ? "6 6" : undefined} />)}
                </svg>
                {name}
              </button>
            ))}
          </div>
        </section>
      ))}
      <p className="hint">Drag on the page to draw. Use the lasso to move, resize or recolour a shape.</p>
    </Dialog>
  );
}
