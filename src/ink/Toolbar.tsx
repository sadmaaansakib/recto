import { Eraser, Hand, Highlighter, Lasso, PenLine, RectangleHorizontal, Scissors, SlidersHorizontal, Type } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Dialog } from "../ui/ui.tsx";
import { soften, type Pressure } from "./pressure.ts";
import { strokePath } from "./render.ts";
import { INKS, MARKER_WIDTHS, MARKERS, PEN_WIDTHS, tools, useTools, type Tool } from "./tools.ts";

const TOOLS: { id: Tool; name: string; key: string; icon: ReactNode }[] = [
  { id: "pen", name: "Pen", key: "P", icon: <PenLine /> },
  { id: "marker", name: "Highlighter", key: "H", icon: <Highlighter /> },
  { id: "eraser", name: "Eraser", key: "E", icon: <Eraser /> },
  { id: "lasso", name: "Lasso", key: "L", icon: <Lasso /> },
  { id: "text", name: "Text", key: "T", icon: <Type /> },
  { id: "tape", name: "Tape: cover something, tap to reveal", key: "C", icon: <RectangleHorizontal /> },
  { id: "cut", name: "Cut out a problem", key: "Q", icon: <Scissors /> },
  { id: "hand", name: "Move and read", key: "V", icon: <Hand /> },
];

export function Toolbar({ cut, extra }: { cut?: boolean; extra?: ReactNode }) {
  const t = useTools();
  const [settings, setSettings] = useState(false);
  const inking = t.tool === "pen" || t.tool === "marker";
  const colors = t.tool === "marker" ? MARKERS : INKS;
  const widths = t.tool === "marker" ? MARKER_WIDTHS : PEN_WIDTHS;
  return (
    <div className="toolbar" role="toolbar" aria-label="Writing tools">
      <div className="tools">
        {TOOLS.filter((x) => cut || x.id !== "cut").map((x) => (
          <button key={x.id} className="icon" aria-pressed={t.tool === x.id} aria-label={x.name} title={`${x.name} (${x.key})`} onClick={() => tools.set({ tool: x.id })}>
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
            const kind = t.tool as "pen" | "marker";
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
      {settings && <PenSettings onClose={() => setSettings(false)} />}
    </div>
  );
}

const LEVELS: { id: Pressure; name: string; note: string }[] = [
  { id: "off", name: "Off", note: "Every line the same width" },
  { id: "low", name: "Low", note: "A slight change" },
  { id: "medium", name: "Medium", note: "Press harder for thicker" },
  { id: "high", name: "High", note: "Thin to thick, like a brush" },
];

function PenSettings({ onClose }: { onClose: () => void }) {
  const t = useTools();
  return (
    <Dialog title="Pen settings" onClose={onClose}>
      <div className="levels" role="radiogroup" aria-label="Pressure sensitivity">
        <h3>Pressure sensitivity</h3>
        {LEVELS.map((l) => (
          <button key={l.id} type="button" role="radio" aria-checked={t.pressure === l.id} aria-label={l.name} onClick={() => tools.set({ pressure: l.id })}>
            <span>{l.name}<small>{l.note}</small></span>
            <Sample level={l.id} />
          </button>
        ))}
      </div>
      <p className="hint">Changes new writing on this device. Ink already on the page stays as it is.</p>
      <label className="check-row">
        <input type="checkbox" checked={t.finger} onChange={(e) => tools.set({ finger: e.target.checked })} />
        <span>Draw with finger<small>When off, fingers only move the page.</small></span>
      </label>
    </Dialog>
  );
}

/** The same light-to-heavy stroke at each level, drawn by the real pen. */
function Sample({ level }: { level: Pressure }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!, x = c.getContext("2d")!;
    const p = Array.from({ length: 60 }, (_, i) => [8 + i * 2.2, 22 + Math.sin(i / 6) * 9, soften(0.08 + 0.87 * Math.sin((i / 59) * Math.PI) ** 2, level)]).flat();
    x.setTransform(2, 0, 0, 2, 0, 0);
    x.clearRect(0, 0, 146, 44);
    x.fillStyle = INKS[0];
    x.fill(strokePath({ tool: "pen", w: 7, p }));
  }, [level]);
  return <canvas ref={ref} width={292} height={88} aria-hidden="true" />;
}
