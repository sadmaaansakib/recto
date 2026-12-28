import { Plus } from "lucide-react";
import { useState } from "react";
import { Link } from "wouter";
import { dueQuestions, statusOf, type Course, type Notebook, type Question } from "../lib/model.ts";
import { libraryId } from "../lib/session.ts";
import { useRecs, useSpace } from "../lib/space.ts";
import { day, daysBetween, inDays } from "../lib/srs.ts";
import { CourseForm, NotebookForm, QuestionForm } from "../ui/forms.tsx";
import { ago, plural } from "../ui/ui.tsx";

export function Today() {
  const lib = useSpace(libraryId());
  const courses = useRecs<Course>(lib, "course");
  const notebooks = useRecs<Notebook>(lib, "notebook");
  const questions = useRecs<Question>(lib, "question");
  const [form, setForm] = useState<"course" | "notebook" | "question" | null>(null);
  const today = day();
  const due = dueQuestions(lib);
  const fresh = questions.filter((q) => statusOf(q.data) === "new").sort((a, b) => b.data.created - a.data.created);
  const recent = [...notebooks].sort((a, b) => b.data.opened - a.data.opened).slice(0, 6);
  const course = (id: string) => courses.find((c) => c.id === id)?.data;
  const exams = courses.filter((c) => c.data.exam && c.data.exam >= today).sort((a, b) => (a.data.exam! < b.data.exam! ? -1 : 1));
  const empty = !courses.length && !notebooks.length && !questions.length;

  return (
    <section className="screen today">
      <article className="sheet">
        <header>
          <time dateTime={today}>{new Date().toLocaleDateString(undefined, { day: "numeric", month: "short" })}</time>
          <h1>{new Date().toLocaleDateString(undefined, { weekday: "long" })}</h1>
        </header>
        {empty ? (
          <ol>
            <li><span className="margin">1</span><button className="line" onClick={() => setForm("course")}><mark>Add your first course</mark></button></li>
            <li><span className="margin">2</span><span className="line">Import lecture slides or start on ruled paper</span></li>
            <li><span className="margin">3</span><span className="line">Cut a problem out of a page and solve it</span></li>
            <li><span className="margin">4</span><span className="line">It comes back for a redo before you forget it</span></li>
          </ol>
        ) : (
          <ol>
            {due.map((q) => (
              <li key={q.id}>
                <span className="margin">{q.data.schedule!.due < today ? "late" : "redo"}</span>
                <Link href={"/question/" + q.id} className="line"><mark>{q.data.title}</mark><small>{course(q.data.course)?.name}</small></Link>
              </li>
            ))}
            {fresh.slice(0, Math.max(3, 9 - due.length)).map((q) => (
              <li key={q.id}>
                <span className="margin">new</span>
                <Link href={"/question/" + q.id} className="line"><span>{q.data.title}</span><small>{course(q.data.course)?.name}</small></Link>
              </li>
            ))}
            {!due.length && <li><span className="margin" /><span className="line quiet">{fresh.length ? "No redos due today." : "Nothing due. Add a problem, or carry on with your notes."}</span></li>}
          </ol>
        )}
        <footer>
          <button onClick={() => setForm("question")}><Plus />Problem</button>
          <button onClick={() => setForm("notebook")}><Plus />Notebook</button>
        </footer>
      </article>

      <div className="beside">
        {exams.length > 0 && (
          <section>
            <h2>Exams</h2>
            <ul className="exams">
              {exams.map((c) => {
                const n = daysBetween(today, c.data.exam!);
                const open = questions.filter((q) => q.data.course === c.id && statusOf(q.data) !== "later").length;
                return (
                  <li key={c.id}>
                    <Link href={"/course/" + c.id}>
                      <i className="spine" style={{ background: c.data.color }} />
                      <span>{c.data.name}<small>{open ? `${plural(open, "problem")} to work through` : "Nothing waiting"}</small></span>
                      <strong className={n <= 7 ? "soon" : ""}>{inDays(n)}</strong>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        <section className="phone-only">
          <h2>Courses</h2>
          <ul className="exams">
            {courses.map((c) => (
              <li key={c.id}><Link href={"/course/" + c.id}><i className="spine" style={{ background: c.data.color }} /><span>{c.data.name}</span></Link></li>
            ))}
          </ul>
          <button onClick={() => setForm("course")}><Plus />Course</button>
        </section>
        {recent.length > 0 && (
          <section>
            <h2>Carry on writing</h2>
            <div className="shelf">
              {recent.map((n) => <Cover key={n.id} id={n.id} n={n.data} color={course(n.data.course)?.color} sub={ago(n.data.opened)} />)}
            </div>
          </section>
        )}
      </div>
      {form === "course" && <CourseForm onClose={() => setForm(null)} />}
      {form === "notebook" && <NotebookForm course="" onClose={() => setForm(null)} />}
      {form === "question" && <QuestionForm course="" onClose={() => setForm(null)} />}
    </section>
  );
}

export function Cover({ id, n, color = "#4a5568", sub }: { id: string; n: { title: string }; color?: string; sub: string }) {
  return (
    <Link href={"/notebook/" + id} className="cover" style={{ "--cover": color } as React.CSSProperties}>
      <span className="label">{n.title}</span>
      <small>{sub}</small>
    </Link>
  );
}
