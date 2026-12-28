import { ArrowLeft, FilePlus2, Redo2, Trash2, Undo2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { submissionId, type Rec } from "../../shared/protocol.ts";
import { InkCanvas, type InkHandle } from "../ink/InkCanvas.tsx";
import { Toolbar } from "../ink/Toolbar.tsx";
import type { El, PageData } from "../ink/types.ts";
import { newId } from "../lib/ids.ts";
import {
  dueQuestions, finishAttempt, newPage, packAttempt, sortPages, startAttempt,
  type Attempt, type Challenge, type Course, type Question, type Submission,
} from "../lib/model.ts";
import { libraryId, useMe } from "../lib/session.ts";
import { openSpace, useRec, useRecs, useSpace, useStatus, type Space } from "../lib/space.ts";
import { day, daysBetween, inDays, review, type Grade } from "../lib/srs.ts";
import { ago, clock, complain, Dialog, ordered, PageView, plural, toast } from "../ui/ui.tsx";

const GRADES: { id: Grade; name: string }[] = [
  { id: "stuck", name: "Got stuck" }, { id: "shaky", name: "Shaky" }, { id: "solid", name: "Solid" }, { id: "easy", name: "Easy" },
];
const gradeName = (g?: Grade) => GRADES.find((x) => x.id === g)?.name ?? "Unfinished";

export default function QuestionScreen({ id }: { id: string }) {
  const lib = useSpace(libraryId());
  const q = useRec<Question>(lib, id);
  if (!q) return <section className="screen"><h1>This problem is gone</h1><p><Link href="/">Go to Today</Link></p></section>;
  return <Solve id={id} q={q.data} lib={lib} />;
}

function Solve({ id, q, lib }: { id: string; q: Question; lib: Space }) {
  const s = useSpace(q.space);
  const me = useMe();
  const { loaded } = useStatus(s);
  const attempts = [...useRecs<Attempt>(s, "attempt")].sort((a, b) => b.data.started - a.data.started);
  const active = attempts.find((a) => !a.data.grade);
  const past = attempts.filter((a) => a.data.grade);
  const course = useRec<Course>(lib, q.course);
  const [checking, setChecking] = useState(false);
  const [looking, setLooking] = useState<string | null>(null);
  const [sharing, setSharing] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const [finished, setFinished] = useState<string | null>(null);
  const [, go] = useLocation();
  const back = q.challenge ? `/circle/${q.challenge.circle}/${encodeURIComponent(q.challenge.id)}` : q.course ? "/course/" + q.course : "/";
  if (!loaded) return null;

  const grade = (g: Grade) => {
    if (!active) return;
    const sch = finishAttempt(lib, id, active.id, g, course?.data.exam);
    setChecking(false);
    setFinished(active.id);
    if (sch) toast(`You'll redo this ${inDays(sch.interval)}`);
  };
  const next = dueQuestions(lib).find((x) => x.id !== id);

  return (
    <div className="desk">
      <header className="desk-head">
        <Link href={back} className="icon" aria-label="Back"><ArrowLeft /></Link>
        <h1>{q.title}<small>{course?.data.name ?? (q.challenge ? "From a circle" : "")}</small></h1>
        {active && !checking && <Timer key={active.id} s={s} attempt={active} />}
        {active && !checking && <button className="primary" onClick={() => setChecking(true)}>Check my work</button>}
      </header>
      <div className="desk-body solve">
        <aside className="question">
          {q.text && <p className="q-text">{q.text}</p>}
          {q.image && <img src={q.image} alt="The question" />}
          {q.from && <p className="hint">From <Link href={`/notebook/${q.from.notebook}?page=${q.from.page}`}>{q.from.label}</Link></p>}

          {checking && active && (
            <section className="check">
              <h2>How did it go?</h2>
              {q.answer ? <div className="answer"><h3>Answer</h3><p>{q.answer}</p></div> : <AddAnswer onSave={(answer) => lib.patch(id, { answer })} />}
              {past[0] && <p>Compare with <button className="link" onClick={() => setLooking(past[0].id)}>your last attempt</button>, {gradeName(past[0].data.grade).toLowerCase()} {ago(past[0].data.started)}.</p>}
              <div className="grades">
                {GRADES.map((g) => (
                  <button key={g.id} className={g.id} onClick={() => grade(g.id)}>
                    {g.name}<small>{inDays(review(q.schedule, g.id, day(), course?.data.exam).interval)}</small>
                  </button>
                ))}
              </div>
              <button className="quiet" onClick={() => setChecking(false)}>Keep working</button>
            </section>
          )}

          {!active && (
            <section className="check">
              <button className="primary big" onClick={() => { setFinished(null); startAttempt(q); }}>{past.length ? "Try again on a clean sheet" : "Start solving"}</button>
              {q.schedule && !finished && <p className="hint">Next redo {inDays(daysBetween(day(), q.schedule.due))}.</p>}
              {finished && next && <Link className="button" href={"/question/" + next.id}>Next: {next.data.title}</Link>}
              {finished && !q.challenge && <button onClick={() => setSharing(finished)}>Challenge a circle with this</button>}
              {q.challenge && past[0] && <HandIn q={q} attempt={past[0]} />}
            </section>
          )}

          {!checking && past.length > 0 && (
            <section>
              <h2>{plural(past.length, "past attempt")}</h2>
              <ul className="attempts">
                {past.map((a) => (
                  <li key={a.id}><button onClick={() => setLooking(a.id)}><span className={"grade " + a.data.grade}>{gradeName(a.data.grade)}</span><small>{ago(a.data.started)}, {clock(a.data.seconds)}</small></button></li>
                ))}
              </ul>
              {active && <p className="hint">Try it cold first. Looking back early makes the redo less useful.</p>}
            </section>
          )}
          {!checking && (
            <p className="end"><button className="quiet" onClick={() => {
              if (!sure) return setSure(true);
              lib.remove(id);
              go(back);
            }}><Trash2 />{sure ? "Yes, delete this problem" : "Delete problem"}</button></p>
          )}
        </aside>
        <div className="surface">
          {active ? <Sheet key={active.id} s={s} attempt={active.id} locked={checking} />
            : past[0] ? <Review s={s} attempt={past[0].id} />
            : <p className="waiting">Your sheet appears here when you start.</p>}
        </div>
      </div>
      {looking && <Dialog wide title="Past attempt" onClose={() => setLooking(null)}><Review s={s} attempt={looking} /></Dialog>}
      {sharing && (me
        ? <ChallengeForm id={id} q={q} attempt={sharing} lib={lib} onClose={() => setSharing(null)} />
        : <Dialog title="Challenge a circle" onClose={() => setSharing(null)}><p>Circles need an account, so friends know whose problem it is.</p><footer><Link className="button primary" href="/account">Create an account</Link></footer></Dialog>)}
    </div>
  );
}

function AddAnswer({ onSave }: { onSave: (a: string) => void }) {
  const [v, set] = useState("");
  return (
    <form className="add-answer" onSubmit={(e) => { e.preventDefault(); if (v.trim()) onSave(v.trim()); }}>
      <label className="field"><span>No answer saved yet. Add one for next time?</span><textarea rows={2} value={v} onChange={(e) => set(e.target.value)} /></label>
      {v.trim() && <button>Save answer</button>}
    </form>
  );
}

function Timer({ s, attempt }: { s: Space; attempt: Rec<Attempt> }) {
  const [n, setN] = useState(attempt.data.seconds);
  const [shown, setShown] = useState(true);
  const latest = useRef(n);
  latest.current = n;
  useEffect(() => {
    const save = () => {
      if (s.get<Attempt>(attempt.id)?.data.seconds !== latest.current) s.patch(attempt.id, { seconds: latest.current });
    };
    const t = setInterval(() => {
      if (document.hidden) return;
      setN((v) => v + 1);
      if (latest.current % 20 === 19) save();
    }, 1000);
    return () => { clearInterval(t); save(); };
  }, []);
  return <button className="timer" title={shown ? "Hide timer" : "Show timer"} onClick={() => setShown(!shown)}>{shown ? clock(n) : "Timer"}</button>;
}

function Sheet({ s, attempt, locked }: { s: Space; attempt: string; locked: boolean }) {
  const recs = useRecs<PageData>(s, "page", attempt);
  const pages = useMemo(() => sortPages(recs), [recs]);
  const ink = useRef<InkHandle>(null);
  const [can, setCan] = useState({ undo: false, redo: false });
  const more = () => {
    s.put({ id: newId(), kind: "page", parent: attempt, data: newPage((pages.at(-1)?.data.order ?? 0) + 1, pages.at(-1)?.data.paper ?? "grid") });
    setTimeout(() => ink.current?.goTo(pages.length), 60);
  };
  return (
    <>
      <InkCanvas ref={ink} space={s} pages={pages} viewKey={attempt} readOnly={locked} onHistory={(undo, redo) => setCan({ undo, redo })} />
      {!locked && (
        <Toolbar extra={
          <div className="tools">
            <button className="icon" aria-label="Undo" title="Undo" disabled={!can.undo} onClick={() => ink.current?.undo()}><Undo2 /></button>
            <button className="icon" aria-label="Redo" title="Redo" disabled={!can.redo} onClick={() => ink.current?.redo()}><Redo2 /></button>
            <button className="icon" aria-label="Add sheet" title="Add sheet" onClick={more}><FilePlus2 /></button>
          </div>
        } />
      )}
    </>
  );
}

function Review({ s, attempt }: { s: Space; attempt: string }) {
  const pages = sortPages(useRecs<PageData>(s, "page", attempt));
  return <div className="reading">{pages.map((p) => <ReviewPage key={p.id} s={s} p={p} />)}</div>;
}
function ReviewPage({ s, p }: { s: Space; p: Rec<PageData> }) {
  const recs = useRecs<El>(s, "el", p.id);
  const els = useMemo(() => ordered(recs), [recs]);
  return <PageView space={s.id} page={p.data} els={els} width={720} />;
}

function HandIn({ q, attempt }: { q: Question; attempt: Rec<Attempt> }) {
  const me = useMe();
  const circle = useSpace(q.challenge!.circle);
  const { link } = useStatus(circle);
  const mine = useRec<Submission>(circle, submissionId(q.challenge!.id, me?.user.id ?? ""));
  const [, go] = useLocation();
  const to = `/circle/${q.challenge!.circle}/${encodeURIComponent(q.challenge!.id)}`;
  if (!me) return null;
  if (mine) return <Link className="button" href={to}>See everyone's solutions</Link>;
  return (
    <>
      <button disabled={link !== "on"} onClick={() => { handIn(circle, me.user, q, q.challenge!.id, attempt); go(to); }}>Hand in to your circle</button>
      <p className="hint">{link === "on" ? "Handing in is final. It opens everyone else's solutions." : "Go online to hand this in."}</p>
    </>
  );
}

function handIn(circle: Space, user: { id: string; name: string }, q: Question, challenge: string, attempt: Rec<Attempt>) {
  const data: Submission = { author: user.id, name: user.name, at: Date.now(), seconds: attempt.data.seconds, sheets: packAttempt(q, attempt.id) };
  circle.put({ id: submissionId(challenge, user.id), kind: "sub", parent: challenge, data });
}

function ChallengeForm({ id, q, attempt, lib, onClose }: { id: string; q: Question; attempt: string; lib: Space; onClose: () => void }) {
  const me = useMe()!;
  const [to, setTo] = useState(me.circles[0]?.id ?? "");
  const [, go] = useLocation();
  const send = async () => {
    try {
      const circle = openSpace(to);
      const release = circle.acquire();
      await circle.ready;
      const challenge = newId();
      circle.put({
        id: challenge, kind: "challenge", parent: "",
        data: { author: me.user.id, name: me.user.name, at: Date.now(), title: q.title, text: q.text, image: q.image } satisfies Challenge,
      });
      const a = openSpace(q.space).get<Attempt>(attempt);
      if (a) handIn(circle, me.user, q, challenge, a);
      lib.patch(id, { challenge: { circle: to, id: challenge } });
      release();
      go(`/circle/${to}/${challenge}`);
    } catch (e) {
      complain(e);
    }
  };
  return (
    <Dialog title="Challenge a circle" onClose={onClose}>
      {me.circles.length ? (
        <>
          <p>Your friends get the problem. Your solution stays sealed for each of them until they hand in their own.</p>
          <label className="field"><span>Circle</span><select value={to} onChange={(e) => setTo(e.target.value)}>{me.circles.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <footer><button className="primary" onClick={() => void send()}>Send challenge</button></footer>
        </>
      ) : <><p>Start a circle first, then invite your friends with its code.</p><footer><Link className="button primary" href="/circles">Start a circle</Link></footer></>}
    </Dialog>
  );
}
