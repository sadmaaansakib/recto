import { useEffect, useRef, useState } from "react";
import { drawPaper, TINTS } from "../ink/render.ts";
import { useLocation } from "wouter";
import type { Paper } from "../ink/types.ts";
import { A4, COLORS, createCourse, createNotebook, createQuestion, importPdf, newPage, type Course, type Notebook } from "../lib/model.ts";
import { queueDrive } from "../lib/drive.ts";
import { newId } from "../lib/ids.ts";
import { libraryId } from "../lib/session.ts";
import { useRecs, useSpace } from "../lib/space.ts";
import { complain, Dialog, Field, toast } from "./ui.tsx";

export const PAPERS: { id: Paper; name: string }[] = [
  { id: "ruled", name: "Ruled" }, { id: "grid", name: "Grid" }, { id: "dots", name: "Dots" },
  { id: "cornell", name: "Cornell" }, { id: "blank", name: "Blank" },
  { id: "narrow", name: "Narrow" }, { id: "iso", name: "Isometric" }, { id: "music", name: "Music" },
  { id: "todo", name: "To do" }, { id: "day", name: "Day plan" }, { id: "week", name: "Week plan" },
];
/** The real page, drawn small. */
function PaperThumb({ paper, tint }: { paper: Paper; tint: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!, x = c.getContext("2d")!, k = c.width / A4.w;
    x.setTransform(k, 0, 0, k, 0, 0);
    drawPaper(x, { ...A4, paper, tint }, k);
  }, [paper, tint]);
  return <canvas ref={ref} className="swatch-paper" width={160} height={226} aria-hidden="true" />;
}
const TINT_NAMES = ["White", "Cream", "Pale blue", "Pale green"];
export function PaperPicker({ value, onChange, tint, onTint }: { value: Paper | null; onChange: (p: Paper) => void; tint: string; onTint: (t: string) => void }) {
  return (
    <>
    <div className="tints" role="radiogroup" aria-label="Paper colour">
      {TINTS.map((c, i) => <button key={c} type="button" role="radio" aria-checked={tint === c} onClick={() => onTint(c)}><i style={{ background: c }} />{TINT_NAMES[i]}</button>)}
    </div>
    <div className="papers" role="radiogroup" aria-label="Paper">
      {PAPERS.map((p) => (
        <button type="button" key={p.id} role="radio" aria-checked={value === p.id} onClick={() => onChange(p.id)}>
          <PaperThumb paper={p.id} tint={tint} />{p.name}
        </button>
      ))}
    </div>
    </>
  );
}

export function CourseForm({ course, onClose }: { course?: { id: string; data: Course }; onClose: () => void }) {
  const lib = useSpace(libraryId());
  const [, go] = useLocation();
  const used = lib.list<Course>("course").length;
  const [f, set] = useState<Course>(course?.data ?? { name: "", code: "", color: COLORS[used % COLORS.length] });
  return (
    <Dialog title={course ? "Edit course" : "New course"} onClose={onClose}>
      <form onSubmit={(e) => {
        e.preventDefault();
        const data = { ...f, name: f.name.trim(), code: f.code.trim(), exam: f.exam || undefined };
        if (course) lib.patch(course.id, data);
        else go("/course/" + createCourse(lib, data));
        onClose();
      }}>
        <Field label="Course name"><input autoFocus required value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} placeholder="Discrete Mathematics" /></Field>
        <div className="row">
          <Field label="Code"><input value={f.code} onChange={(e) => set({ ...f, code: e.target.value })} placeholder="CSE 2213" /></Field>
          <Field label="Exam date"><input type="date" value={f.exam ?? ""} onChange={(e) => set({ ...f, exam: e.target.value })} /></Field>
        </div>
        <p className="hint">With an exam date, every problem comes back at least once before it.</p>
        <div className="swatches" role="radiogroup" aria-label="Cover colour">
          {COLORS.map((c) => (
            <button key={c} type="button" role="radio" aria-checked={f.color === c} aria-label={c} style={{ background: c }} onClick={() => set({ ...f, color: c })} />
          ))}
        </div>
        <footer><button className="primary">{course ? "Save course" : "Create course"}</button></footer>
      </form>
    </Dialog>
  );
}

export function NotebookForm({ course, onClose }: { course: string; onClose: () => void }) {
  const lib = useSpace(libraryId());
  const [, go] = useLocation();
  const [title, setTitle] = useState("");
  const [paper, setPaper] = useState<Paper>("ruled");
  const [tint, setTint] = useState(TINTS[0]);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog wide title="New notebook" onClose={onClose}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          const id = newId("n_");
          const pages = file ? await importPdf(id, file, 1) : [newPage(1, paper, tint)];
          createNotebook(lib, title.trim() || file?.name.replace(/\.pdf$/i, "") || "Untitled", course, paper, pages, id);
          go("/notebook/" + id);
          onClose();
        } catch (err) {
          complain(err);
          setBusy(false);
        }
      }}>
        <Field label="Title"><input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder={file?.name.replace(/\.pdf$/i, "") ?? "Lecture notes"} /></Field>
        {!file && <PaperPicker value={paper} onChange={setPaper} tint={tint} onTint={setTint} />}
        <Field label="Or start from a PDF" hint="Slides, a chapter or a past paper. You write directly on its pages.">
          <input type="file" accept="application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </Field>
        <footer><button className="primary" disabled={busy}>{busy ? "Reading PDF" : "Create notebook"}</button></footer>
      </form>
    </Dialog>
  );
}

/** Scales a photo down so it syncs quickly and fits in one record. */
export async function shrink(file: Blob, max = 1600): Promise<string> {
  const bmp = await createImageBitmap(file).catch(() => { throw new Error("That picture couldn't be opened. Use a JPG, PNG or WebP."); });
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  const x = c.getContext("2d")!;
  x.fillStyle = "#fff";
  x.fillRect(0, 0, c.width, c.height);
  x.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL("image/webp", 0.85);
}

export function QuestionForm({ course, image, from, onClose, stay }: {
  course: string; image?: string; from?: { notebook: string; page: string; label: string }; onClose: () => void; stay?: boolean;
}) {
  const lib = useSpace(libraryId());
  const courses = useRecs<Course>(lib, "course");
  const [, go] = useLocation();
  const [f, set] = useState({ title: "", text: "", answer: "", course, image });
  const save = (open: boolean) => {
    if (!f.text.trim() && !f.image) return toast("Type the question or add a picture of it.", true);
    const title = f.title.trim() || f.text.trim().split("\n")[0].slice(0, 70) || (from ? `From ${from.label}` : "Untitled problem");
    const id = createQuestion(lib, { title, course: f.course, text: f.text.trim() || undefined, image: f.image, answer: f.answer.trim() || undefined, from });
    onClose();
    if (open) go("/question/" + id);
    else toast("Problem saved");
  };
  return (
    <Dialog title={image ? "Save this as a problem" : "New problem"} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save(!stay); }}>
        {f.image && <div className="cutout"><img src={f.image} alt="The question" /></div>}
        <Field label="Title"><input autoFocus value={f.title} onChange={(e) => set({ ...f, title: e.target.value })} placeholder={from ? `From ${from.label}` : "Prove √2 is irrational"} /></Field>
        {!image && (
          <>
            <Field label="Question"><textarea rows={3} value={f.text} onChange={(e) => set({ ...f, text: e.target.value })} /></Field>
            <Field label="Or a photo of it">
              <input type="file" accept="image/*" onChange={(e) => { const p = e.target.files?.[0]; if (p) shrink(p).then((image) => set((f) => ({ ...f, image }))).catch(complain); }} />
            </Field>
          </>
        )}
        <Field label="Answer" hint="Stays hidden until you check your work."><textarea rows={2} value={f.answer} onChange={(e) => set({ ...f, answer: e.target.value })} /></Field>
        <Field label="Course">
          <select value={f.course} onChange={(e) => set({ ...f, course: e.target.value })}>
            <option value="">No course</option>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.data.name}</option>)}
          </select>
        </Field>
        <footer>
          {stay && <button type="button" onClick={() => save(true)}>Save and solve now</button>}
          <button className="primary">{stay ? "Save problem" : "Save and solve"}</button>
        </footer>
      </form>
    </Dialog>
  );
}

export function NotebookSettings({ id, data, onClose }: { id: string; data: Notebook; onClose: () => void }) {
  const lib = useSpace(libraryId());
  const courses = useRecs<Course>(lib, "course");
  const [, go] = useLocation();
  const [f, set] = useState(data);
  const [sure, setSure] = useState(false);
  return (
    <Dialog title="Notebook details" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); lib.patch(id, { title: f.title.trim() || "Untitled", course: f.course }); queueDrive(id, 3000); onClose(); }}>
        <Field label="Title"><input autoFocus onFocus={(e) => e.target.select()} value={f.title} onChange={(e) => set({ ...f, title: e.target.value })} /></Field>
        <Field label="Course">
          <select value={f.course} onChange={(e) => set({ ...f, course: e.target.value })}>
            <option value="">No course</option>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.data.name}</option>)}
          </select>
        </Field>
        <footer>
          <button type="button" className="danger" onClick={() => {
            if (!sure) return setSure(true);
            lib.remove(id);
            onClose();
            go(data.course ? "/course/" + data.course : "/");
          }}>{sure ? "Yes, delete notebook" : "Delete notebook"}</button>
          <button className="primary">Save details</button>
        </footer>
      </form>
    </Dialog>
  );
}
