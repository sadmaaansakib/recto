import { Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { Link, useLocation } from "wouter";
import { statusOf, type Course, type Notebook, type Question } from "../lib/model.ts";
import { libraryId } from "../lib/session.ts";
import { useRec, useRecs, useSpace } from "../lib/space.ts";
import { day, daysBetween, inDays } from "../lib/srs.ts";
import { CourseForm, NotebookForm, QuestionForm } from "../ui/forms.tsx";
import { ago, plural } from "../ui/ui.tsx";
import { Cover } from "./Today.tsx";

export function CourseScreen({ id }: { id: string }) {
  const lib = useSpace(libraryId());
  const course = useRec<Course>(lib, id);
  const notebooks = useRecs<Notebook>(lib, "notebook").filter((n) => n.data.course === id);
  const questions = useRecs<Question>(lib, "question").filter((q) => q.data.course === id);
  const [form, setForm] = useState<"edit" | "notebook" | "question" | null>(null);
  const [sure, setSure] = useState(false);
  const [, go] = useLocation();
  if (!course) return <section className="screen"><h1>This course is gone</h1><p><Link href="/">Go to Today</Link></p></section>;
  const c = course.data, today = day();
  const order = { due: 0, new: 1, later: 2 };
  const list = [...questions].sort((a, b) =>
    order[statusOf(a.data)] - order[statusOf(b.data)] || (a.data.schedule?.due ?? "").localeCompare(b.data.schedule?.due ?? "") || b.data.created - a.data.created);
  const solid = questions.filter((q) => ["solid", "easy"].includes(q.data.schedule?.last ?? "")).length;
  return (
    <section className="screen">
      <header className="screen-head" style={{ "--cover": c.color } as React.CSSProperties}>
        <div>
          <h1>{c.name}</h1>
          <p>{[c.code, c.exam && `Exam ${inDays(daysBetween(today, c.exam))}`, questions.length && `${solid} of ${plural(questions.length, "problem")} solid`].filter(Boolean).join(", ")}</p>
        </div>
        <button onClick={() => setForm("edit")}><Pencil />Edit</button>
      </header>
      <h2>Notebooks</h2>
      <div className="shelf">
        {[...notebooks].sort((a, b) => b.data.opened - a.data.opened).map((n) => <Cover key={n.id} id={n.id} n={n.data} color={c.color} sub={ago(n.data.opened)} />)}
        <button className="cover new" onClick={() => setForm("notebook")}><Plus />New notebook</button>
      </div>
      <h2>Problems</h2>
      <ul className="problems">
        {list.map((q) => {
          const s = statusOf(q.data, today), sch = q.data.schedule;
          return (
            <li key={q.id}>
              <Link href={"/question/" + q.id}>
                <span className="title">{s === "due" ? <mark>{q.data.title}</mark> : q.data.title}</span>
                <span className="meta">{q.data.attempts ? plural(q.data.attempts, "attempt") : "Not tried"}</span>
                <span className={"state " + s}>{s === "new" ? "Try it" : s === "due" ? "Redo now" : `Redo ${inDays(daysBetween(today, sch!.due))}`}</span>
              </Link>
            </li>
          );
        })}
        <li><button className="add" onClick={() => setForm("question")}><Plus />New problem</button></li>
      </ul>
      {!notebooks.length && !questions.length && (
        <p className="end"><button className="quiet" onClick={() => { if (!sure) return setSure(true); lib.remove(id); go("/"); }}>{sure ? "Yes, delete this course" : "Delete course"}</button></p>
      )}
      {form === "edit" && <CourseForm course={course} onClose={() => setForm(null)} />}
      {form === "notebook" && <NotebookForm course={id} onClose={() => setForm(null)} />}
      {form === "question" && <QuestionForm course={id} onClose={() => setForm(null)} />}
    </section>
  );
}
