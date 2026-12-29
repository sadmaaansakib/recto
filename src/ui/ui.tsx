import { X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Rec } from "../../shared/protocol.ts";
import { pageToCanvas } from "../ink/render.ts";
import type { El, PageData } from "../ink/types.ts";

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref} className={wide ? "dialog wide" : "dialog"} aria-label={title}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onPointerDown={(e) => { if (e.target === ref.current) onClose(); }}
    >
      <div className="dialog-body">
        <header><h2>{title}</h2><button className="icon" aria-label="Close" onClick={onClose}><X /></button></header>
        {children}
      </div>
    </dialog>
  );
}

type Toast = { id: number; text: string; bad?: boolean };
let toasts: Toast[] = [];
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
export function toast(text: string, bad = false) {
  const t = { id: Math.random(), text, bad };
  toasts = [...toasts.slice(-2), t];
  emit();
  setTimeout(() => { toasts = toasts.filter((x) => x !== t); emit(); }, bad ? 7000 : 3600);
}
/** Each browser words it differently when part of the app is missing, which happens to a tab left open through an update. */
const OUTDATED = /dynamically imported module|importing a module script/i;
export const complain = (e: unknown) => {
  const text = e instanceof Error ? e.message : String(e);
  toast(OUTDATED.test(text) ? (navigator.onLine ? "Recto was updated. Refresh the page, then try again." : "This needs the internet the first time. Connect, then try again.") : text, true);
};
export function Toasts() {
  const list = useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => toasts);
  return <div className="toasts" role="status">{list.map((t) => <p key={t.id} className={t.bad ? "bad" : ""}>{t.text}</p>)}</div>;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

/** A page drawn once at a small or reading size, for thumbnails and solutions. */
export function PageView({ space, page, els, width }: { space: string; page: PageData; els: { id: string; data: El }[]; width: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setNear(true), { rootMargin: "300px" });
    io.observe(ref.current!);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!near) return;
    let stop = false;
    const t = setTimeout(async () => {
      const c = await pageToCanvas(space, page, els, (width * Math.min(devicePixelRatio, 2)) / page.w).catch(() => null);
      const out = ref.current;
      if (stop || !out || !c) return;
      out.width = c.width;
      out.height = c.height;
      out.getContext("2d")!.drawImage(c, 0, 0);
    }, 120);
    return () => { stop = true; clearTimeout(t); };
  }, [near, page, els, width]);
  return <canvas ref={ref} className="page-view" style={{ aspectRatio: `${page.w} / ${page.h}` }} />;
}
export const ordered = (els: Rec<El>[]) => [...els].sort((a, b) => a.data.z - b.data.z);

export const clock = (s: number) => {
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return `${h ? h + ":" + String(m).padStart(2, "0") : m}:${String(Math.floor(s) % 60).padStart(2, "0")}`;
};
export const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  const d = Math.round(m / 1440);
  return d === 1 ? "yesterday" : d < 14 ? `${d} days ago` : new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });
};
export const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
