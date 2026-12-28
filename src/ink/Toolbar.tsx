import { Eraser, EyeOff, Hand, Highlighter, Lasso, PenLine, Pipette, Plus, Scissors, Shapes, SlidersHorizontal, Sticker, Trash2, Type } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Dialog } from "../ui/ui.tsx";
import { outline } from "./geometry.ts";
import { soften, type Pressure } from "./pressure.ts";
import { fillStroke, strokePath } from "./render.ts";
import type { ShapeKind } from "./types.ts";
import { INKS, MARKER_WIDTHS, MARKERS, PEN_WIDTHS, RUB_SIZES, tools, useTools, type Pen, type PenKind, type Tool } from "./tools.ts";

const TOOLS: { id: Tool; name: string; key: string; icon: ReactNode }[] = [
  { id: "pen", name: "Pen", key: "P", icon: <PenLine /> },
  { id: "marker", name: "Highlighter", key: "H", icon: <Highlighter /> },
  { id: "eraser", name: "Eraser", key: "E", icon: <Eraser /> },
  { id: "lasso", name: "Lasso", key: "L", icon: <Lasso /> },
  { id: "shape", name: "Shapes", key: "S", icon: <Shapes /> },
  { id: "text", name: "Text", key: "T", icon: <Type /> },
  { id: "sticker", name: "Stickers", key: "K", icon: <Sticker /> },
  { id: "tape", name: "Tape: cover something, tap to reveal", key: "C", icon: <EyeOff /> },
  { id: "cut", name: "Cut out a problem", key: "Q", icon: <Scissors /> },
  { id: "hand", name: "Move and read", key: "V", icon: <Hand /> },
];

export function Toolbar({ cut, extra }: { cut?: boolean; extra?: ReactNode }) {
  const t = useTools();
  const [open, setOpen] = useState<"settings" | "shapes" | "stickers" | null>(null);
  const pick = (id: Tool) => {
    tools.set({ tool: id });
    if (id === "shape") setOpen("shapes");
    if (id === "sticker") setOpen("stickers");
  };
  return (
    <div className="toolbars">
      <div className="toolbar" role="toolbar" aria-label="Writing tools">
        <div className="tools">
          {TOOLS.filter((x) => cut || x.id !== "cut").map((x) => (
            <button key={x.id} className="icon" aria-pressed={t.tool === x.id} aria-label={x.name} title={`${x.name} (${x.key})`} onClick={() => pick(x.id)}>
              {x.icon}
            </button>
          ))}
        </div>
        <div className="tools">
          <button className="icon" aria-label="Pen settings" title="Pen settings" onClick={() => setOpen("settings")}><SlidersHorizontal /></button>
        </div>
        {extra}
      </div>
      <Options />
      {open === "shapes" && <ShapePicker onClose={() => setOpen(null)} />}
      {open === "stickers" && <StickerPicker onClose={() => setOpen(null)} />}
      {open === "settings" && <PenSettings onClose={() => setOpen(null)} />}
    </div>
  );
}

/** The second row: whatever the tool in hand can change. */
function Options() {
  const t = useTools(), pen = tools.pen();
  if (t.tool === "eraser")
    return (
      <div className="toolbar" role="toolbar" aria-label="Eraser options">
        <div className="tools">
          <Choice on={!t.rubPart} pick={() => tools.set({ rubPart: false })}>Whole line</Choice>
          <Choice on={t.rubPart} pick={() => tools.set({ rubPart: true })}>Only what I touch</Choice>
        </div>
        <div className="tools">
          {RUB_SIZES.map((r, i) => (
            <button key={r} className="icon width" aria-pressed={t.rubSize === r} aria-label={["Small", "Medium", "Large"][i] + " eraser"} onClick={() => tools.set({ rubSize: r })}>
              <i className="dot" style={{ width: 8 + i * 6, height: 8 + i * 6 }} />
            </button>
          ))}
        </div>
        <div className="tools"><Choice on={t.rubMarkerOnly} pick={() => tools.set({ rubMarkerOnly: !t.rubMarkerOnly })}>Highlighter only</Choice></div>
      </div>
    );
  if (t.tool === "lasso") {
    const flip = (k: keyof typeof t.pick) => tools.set({ pick: { ...t.pick, [k]: !t.pick[k] } });
    return (
      <div className="toolbar" role="toolbar" aria-label="Lasso options">
        <div className="tools">
          <Choice on={t.pick.pen} pick={() => flip("pen")}>Writing</Choice>
          <Choice on={t.pick.marker} pick={() => flip("marker")}>Highlighter</Choice>
          <Choice on={t.pick.rest} pick={() => flip("rest")}>Everything else</Choice>
        </div>
      </div>
    );
  }
  if (!["pen", "marker", "shape", "text"].includes(t.tool)) return null;
  const marker = t.tool === "marker";
  const now = marker ? t.marker : pen;
  const set = (p: { c?: string; w?: number }) => (marker ? tools.set({ marker: { ...t.marker, ...p } }) : tools.setPen(p));
  const colors = marker ? MARKERS : INKS, widths = marker ? MARKER_WIDTHS : PEN_WIDTHS;
  return (
    <div className="toolbar" role="toolbar" aria-label="Colour and thickness">
      {t.tool === "pen" && (
        <div className="tools" role="radiogroup" aria-label="My pens">
          {t.pens.map((p, i) => (
            <button key={i} className="pen" role="radio" aria-checked={i === t.at} aria-label={`Pen ${i + 1}, ${KINDS.find((k) => k.id === p.kind)!.name}`} title={KINDS.find((k) => k.id === p.kind)!.name} onClick={() => tools.set({ at: i })}><PenArt pen={p} /></button>
          ))}
          {t.pens.length < 8 && <button className="icon" aria-label="New pen" title="New pen, copied from this one" onClick={() => tools.set({ pens: [...t.pens, { ...pen }], at: t.pens.length })}><Plus /></button>}
          {t.pens.length > 1 && <button className="icon" aria-label="Delete this pen" title="Delete this pen" onClick={tools.dropPen}><Trash2 /></button>}
        </div>
      )}
      <div className="tools">
        {colors.map((c) => <button key={c} className="swatch" aria-pressed={now.c === c} aria-label={"Colour " + c} style={{ background: c }} onClick={() => set({ c })} />)}
        <label className={colors.includes(now.c) ? "swatch any" : "swatch any on"} style={colors.includes(now.c) ? undefined : { background: now.c }} title="Any colour">
          <Pipette /><input type="color" className="sr" aria-label="Any colour" value={now.c} onChange={(e) => set({ c: e.target.value })} />
        </label>
      </div>
      {t.tool === "text" ? (
        <div className="tools">
          {[16, 20, 30].map((s) => (
            <button key={s} className="icon" aria-pressed={t.textSize === s} aria-label={`Text size ${s}`} onClick={() => tools.set({ textSize: s })}>
              <span style={{ fontSize: 10 + s / 3, fontWeight: 600 }}>A</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="tools">
          {widths.map((w, i) => (
            <button key={w} className="icon width" aria-pressed={now.w === w} aria-label={["Fine", "Medium", "Broad"][i]} onClick={() => set({ w })}><i style={{ height: [2, 4, 8][i] }} /></button>
          ))}
        </div>
      )}
    </div>
  );
}
const Choice = ({ on, pick, children }: { on: boolean; pick: () => void; children: ReactNode }) =>
  <button className="choice" aria-pressed={on} onClick={pick}>{children}</button>;

/** A pen standing tip-up in its case: the tip shows the type, the band shows the colour. */
function PenArt({ pen }: { pen: Pen }) {
  const tip = { ball: "M9 14 L11.4 4 h1.2 L15 14 Z", fountain: "M8 14 L12 2 L16 14 Z", pencil: "M7 14 L12 3 L17 14 Z", brush: "M8 14 C6.5 8 11 7 12 1 C13 7 17.5 8 16 14 Z" }[pen.kind];
  return (
    <svg viewBox="0 0 24 40" aria-hidden="true">
      <path d={tip} fill={pen.kind === "pencil" ? "#e8cfa6" : pen.c} />
      {pen.kind === "pencil" && <path d="M10.2 7 L12 3 L13.8 7 Z" fill={pen.c} />}
      {pen.kind === "fountain" && <path d="M12 5 V11" stroke="#fff" strokeWidth="1" />}
      <rect x="7" y="14" width="10" height="26" fill={pen.kind === "pencil" ? pen.c : "#dfe5e3"} />
      <rect x="7" y="18" width="10" height="5" fill={pen.c} />
    </svg>
  );
}

const LEVELS: { id: Pressure; name: string }[] = [
  { id: "off", name: "Off" }, { id: "low", name: "Low" }, { id: "medium", name: "Medium" }, { id: "high", name: "High" },
];
const KINDS: { id: PenKind; name: string; note: string }[] = [
  { id: "ball", name: "Ballpoint", note: "Crisp and even, for everyday writing" },
  { id: "fountain", name: "Fountain pen", note: "Broad one way, fine the other" },
  { id: "pencil", name: "Pencil", note: "Grainy, darker when you press" },
  { id: "brush", name: "Brush pen", note: "Soft and rounded" },
];

function PenSettings({ onClose }: { onClose: () => void }) {
  const t = useTools(), pen = tools.pen();
  const flag = (key: "finger" | "fingerScroll" | "tidy" | "scribble", name: string, note: string) => (
    <label className="check-row">
      <input type="checkbox" checked={t[key]} onChange={(e) => tools.set({ [key]: e.target.checked })} />
      <span>{name}<small>{note}</small></span>
    </label>
  );
  return (
    <Dialog title="Pen settings" onClose={onClose}>
      <div className="levels" role="radiogroup" aria-label="Pen type">
        <h3>{`Pen ${t.at + 1}`}</h3>
        {KINDS.map((k) => (
          <button key={k.id} type="button" role="radio" aria-checked={pen.kind === k.id} aria-label={k.name} onClick={() => tools.setPen({ kind: k.id })}>
            <span>{k.name}<small>{k.note}</small></span>
            <Sample pen={{ ...pen, kind: k.id }} level={t.pressure} />
          </button>
        ))}
      </div>
      <label className="field"><span>Thickness</span><input type="range" min="0.8" max="8" step="0.2" value={pen.w} onChange={(e) => tools.setPen({ w: Number(e.target.value) })} /></label>
      <div className="field">
        <span id="pressure">Pressure sensitivity</span>
        <div className="segments" role="radiogroup" aria-labelledby="pressure">
          {LEVELS.map((l) => <button key={l.id} type="button" role="radio" aria-checked={t.pressure === l.id} onClick={() => tools.set({ pressure: l.id })}>{l.name}</button>)}
        </div>
        <small>These change new writing on this device. Ink already on the page stays as it is.</small>
      </div>
      {flag("scribble", "Scribble to erase", "Scribble back and forth over something to rub it out.")}
      {flag("tidy", "Hold to tidy shapes", "Pause at the end of a line or circle to straighten it.")}
      {flag("finger", "Draw with finger", "When off, fingers only move the page.")}
      {!t.finger && flag("fingerScroll", "Scroll with one finger", "Turn this off if your hand moves the page while you write. Two fingers will still move and zoom it.")}
      {t.pens.length > 1 && <footer><button type="button" className="danger" onClick={() => { tools.dropPen(); onClose(); }}>Delete this pen</button></footer>}
    </Dialog>
  );
}

/** The same light-to-heavy loops each time, drawn by the real pen. */
function Sample({ pen, level }: { pen: Pen; level: Pressure }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!, x = c.getContext("2d")!;
    const p = Array.from({ length: 120 }, (_, i) => {
      const a = i / 5.2;
      return [14 + i * 0.95 - Math.sin(a) * 9, 22 - Math.cos(a) * 11, soften(0.08 + 0.87 * Math.sin((i / 119) * Math.PI) ** 2, level)];
    }).flat();
    x.setTransform(2, 0, 0, 2, 0, 0);
    x.clearRect(0, 0, 146, 44);
    const e = { tool: "pen" as const, nib: pen.kind === "brush" ? undefined : pen.kind, c: pen.c, w: pen.kind === "brush" ? pen.w * 1.75 : pen.w, p };
    fillStroke(x, e, strokePath(e));
  }, [pen.kind, pen.c, pen.w, level]);
  return <canvas ref={ref} width={292} height={88} aria-hidden="true" />;
}

const STICKERS: { title: string; items: string[] }[] = [
  { title: "Mark it", items: ["⭐", "❗", "❓", "✅", "❌", "📌", "🔑", "💡", "⚠️", "🔥", "🎯", "🏁"] },
  { title: "Study", items: ["📖", "📝", "🧪", "🧮", "📐", "💻", "🧠", "⏰", "📅", "🎓", "🔬", "🌍"] },
  { title: "Mood", items: ["😀", "🤔", "😴", "😭", "🎉", "👏", "💪", "☕", "🍕", "🌱", "🌙", "❤️"] },
];
function StickerPicker({ onClose }: { onClose: () => void }) {
  const t = useTools();
  return (
    <Dialog title="Stickers" onClose={onClose}>
      {STICKERS.map((g) => (
        <section key={g.title}>
          <h3>{g.title}</h3>
          <div className="stickers" role="radiogroup" aria-label={g.title}>
            {g.items.map((s) => <button key={s} type="button" role="radio" aria-checked={t.sticker === s} onClick={() => { tools.set({ tool: "sticker", sticker: s }); onClose(); }}>{s}</button>)}
          </div>
        </section>
      ))}
      <p className="hint">Tap the page to place it. Use the lasso to move or resize it.</p>
    </Dialog>
  );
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
