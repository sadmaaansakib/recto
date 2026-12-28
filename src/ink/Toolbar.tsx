import { Eraser, Hand, Highlighter, Lasso, PenLine, Pointer, RectangleHorizontal, Scissors, Type } from "lucide-react";
import type { ReactNode } from "react";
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
      {navigator.maxTouchPoints > 0 && t.tool !== "hand" && (
        <div className="tools">
          <button className="icon soft" aria-pressed={t.finger} aria-label="Draw with finger" title={t.finger ? "Fingers draw. Tap to make them move the page." : "Fingers move the page. Tap to draw with them."} onClick={() => tools.set({ finger: !t.finger })}><Pointer /></button>
        </div>
      )}
      {extra}
    </div>
  );
}
