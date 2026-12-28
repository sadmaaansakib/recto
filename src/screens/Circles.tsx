import { Copy, Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { submissionId, type Rec } from "../../shared/protocol.ts";
import { newId } from "../lib/ids.ts";
import { createQuestion, type Challenge, type Comment, type Question, type Submission } from "../lib/model.ts";
import { api, libraryId, refreshMe, useMe } from "../lib/session.ts";
import { useRec, useRecs, useSpace, useStatus } from "../lib/space.ts";
import { shrink } from "../ui/forms.tsx";
import { ago, clock, complain, Dialog, Field, PageView, plural, toast } from "../ui/ui.tsx";
import { SignIn } from "./Account.tsx";
import { Cover } from "./Today.tsx";

const useFreshMe = () => {
  useEffect(() => void refreshMe(), []);
  return useMe();
};

export function CirclesScreen() {
  const me = useFreshMe();
  const [, go] = useLocation();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  if (!me)
    return (
      <section className="screen narrow">
        <h1>Study circles</h1>
        <p>A circle is you and a few friends. Send each other problems, solve them separately, then compare. Nobody sees another solution until they hand in their own.</p>
        <SignIn />
      </section>
    );
  const run = async (f: () => Promise<{ id: string }>) => {
    try {
      const { id } = await f();
      await refreshMe();
      go("/circle/" + id);
    } catch (e) {
      complain(e);
    }
  };
  return (
    <section className="screen">
      <h1>Study circles</h1>
      <ul className="circles">
        {me.circles.map((c) => (
          <li key={c.id}><Link href={"/circle/" + c.id}><strong>{c.name}</strong><span>{c.members.map((m) => m.name).join(", ")}</span></Link></li>
        ))}
        {!me.circles.length && <li className="quiet">You're not in a circle yet. Start one, or join with a friend's code.</li>}
      </ul>
      <div className="pair">
        <form className="card" onSubmit={(e) => { e.preventDefault(); void run(() => api("/circles", { name })); }}>
          <Field label="Start a circle"><input required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="Algorithms study group" /></Field>
          <footer><button className="primary">Start circle</button></footer>
        </form>
        <form className="card" onSubmit={(e) => { e.preventDefault(); void run(() => api("/circles/join", { code })); }}>
          <Field label="Join with a code"><input required value={code} autoCapitalize="characters" autoCorrect="off" onChange={(e) => setCode(e.target.value)} /></Field>
          <footer><button>Join circle</button></footer>
        </form>
      </div>
    </section>
  );
}

export function JoinScreen({ code }: { code: string }) {
  const me = useMe();
  const [, go] = useLocation();
  const [busy, setBusy] = useState(false);
  if (!me) return <section className="screen narrow"><h1>You're invited to a circle</h1><p>Create an account or sign in, then open the invite link again to join.</p><SignIn /></section>;
  return (
    <section className="screen narrow">
      <h1>Join this circle?</h1>
      <p>Its members will see your name, {me.user.name}, and any work you hand in.</p>
      <button className="primary" disabled={busy} onClick={async () => {
        setBusy(true);
        try {
          const { id } = await api("/circles/join", { code });
          await refreshMe();
          go("/circle/" + id, { replace: true });
        } catch (e) {
          complain(e);
          setBusy(false);
        }
      }}>Join circle</button>
    </section>
  );
}

export function CircleScreen({ id }: { id: string }) {
  const me = useFreshMe();
  const s = useSpace(id);
  const lib = useSpace(libraryId());
  const challenges = useRecs<Challenge>(s, "challenge");
  const subs = useRecs<Submission>(s, "sub");
  const { link } = useStatus(s);
  const [, go] = useLocation();
  const [sure, setSure] = useState(false);
  const [posting, setPosting] = useState(false);
  const circle = me?.circles.find((c) => c.id === id);
  if (!me || !circle) return <section className="screen"><h1>You're not in this circle</h1><p><Link href="/circles">See your circles</Link></p></section>;
  const shares = me.shares.filter((x) => x.circleId === id);
  const link_ = `${location.origin}/join/${circle.invite}`;
  return (
    <section className="screen">
      <header className="screen-head plain">
        <div><h1>{circle.name}</h1><p>{circle.members.map((m) => m.name).join(", ")}</p></div>
        <button onClick={() => navigator.clipboard.writeText(link_).then(() => toast("Invite link copied"), () => toast(`Code: ${circle.invite}`))}><Copy />Copy invite link</button>
      </header>
      <p className="hint">Or read out the code: <strong className="code">{circle.invite}</strong></p>
      <h2>Challenges</h2>
      {link !== "on" && !challenges.length && <p className="quiet">Connecting to your circle.</p>}
      <ul className="problems">
        {[...challenges].sort((a, b) => b.data.at - a.data.at).map((c) => {
          const done = subs.filter((x) => x.parent === c.id);
          const mine = done.some((x) => x.data.author === me.user.id);
          return (
            <li key={c.id}>
              <Link href={`/circle/${id}/${c.id}`}>
                <span className="title">{mine ? c.data.title : <mark>{c.data.title}</mark>}</span>
                <span className="meta">{c.data.name}, {ago(c.data.at)}</span>
                <span className={"state " + (mine ? "later" : "due")}>{mine ? `${done.length} of ${circle.members.length} handed in` : "Your turn"}</span>
              </Link>
            </li>
          );
        })}
        <li><button className="add" onClick={() => setPosting(true)}><Plus />New challenge</button></li>
      </ul>
      <h2>Shared notebooks</h2>
      {shares.length ? (
        <div className="shelf">
          {shares.map((x) => <Cover key={x.notebookId} id={x.notebookId} n={{ title: x.title }} color="#17473d" sub={x.ownerId === me.user.id ? "Yours" : `${x.ownerName}, ${x.role === "edit" ? "can write" : "read only"}`} />)}
        </div>
      ) : <p className="quiet">None yet. Open one of your notebooks and choose Share.</p>}
      <p className="end"><button className="quiet" onClick={async () => {
        if (!sure) return setSure(true);
        try { await api(`/circles/${id}/leave`, {}); await refreshMe(); go("/circles"); } catch (e) { complain(e); }
      }}>{sure ? "Yes, leave. Notebooks I shared here stop being shared." : "Leave circle"}</button></p>
      {posting && <PostForm onClose={() => setPosting(false)} onPost={(c) => {
        const cid = newId();
        s.put({ id: cid, kind: "challenge", parent: "", data: { ...c, author: me.user.id, name: me.user.name, at: Date.now() } });
        setPosting(false);
        go(`/circle/${id}/${cid}`);
      }} questions={lib.list<Question>("question")} />}
    </section>
  );
}

function PostForm({ onClose, onPost, questions }: { onClose: () => void; onPost: (c: { title: string; text?: string; image?: string }) => void; questions: Rec<Question>[] }) {
  const [f, set] = useState<{ title: string; text: string; image?: string }>({ title: "", text: "" });
  return (
    <Dialog title="New challenge" onClose={onClose}>
      <form onSubmit={(e) => {
        e.preventDefault();
        if (!f.text.trim() && !f.image) return toast("Type the problem or add a picture of it.", true);
        onPost({ title: f.title.trim(), text: f.text.trim() || undefined, image: f.image });
      }}>
        {questions.length > 0 && (
          <Field label="Use one of your problems">
            <select defaultValue="" onChange={(e) => { const q = questions.find((x) => x.id === e.target.value)?.data; if (q) set({ title: q.title, text: q.text ?? "", image: q.image }); }}>
              <option value="">Write a new one</option>
              {questions.map((q) => <option key={q.id} value={q.id}>{q.data.title}</option>)}
            </select>
          </Field>
        )}
        <Field label="Title"><input required value={f.title} onChange={(e) => set({ ...f, title: e.target.value })} /></Field>
        <Field label="Problem"><textarea rows={3} value={f.text} onChange={(e) => set({ ...f, text: e.target.value })} /></Field>
        {f.image ? <div className="cutout"><img src={f.image} alt="The problem" /></div> : (
          <Field label="Or a photo of it"><input type="file" accept="image/*" onChange={(e) => { const p = e.target.files?.[0]; if (p) shrink(p).then((image) => set((f) => ({ ...f, image }))).catch(complain); }} /></Field>
        )}
        <footer><button className="primary">Send challenge</button></footer>
      </form>
    </Dialog>
  );
}

export function ChallengeScreen({ circle, id }: { circle: string; id: string }) {
  const me = useMe();
  const s = useSpace(circle);
  const lib = useSpace(libraryId());
  const c = useRec<Challenge>(s, id);
  const subs = useRecs<Submission>(s, "sub", id);
  const comments = useRecs<Comment>(s, "comment", id);
  const { link } = useStatus(s);
  const questions = useRecs<Question>(lib, "question");
  const [text, setText] = useState("");
  const [sure, setSure] = useState(false);
  const [, go] = useLocation();
  const members = me?.circles.find((x) => x.id === circle)?.members ?? [];
  if (!me || !c) return <section className="screen"><p className="quiet">{link === "on" || !me ? "This challenge isn't here any more." : "Fetching the challenge."}</p><p><Link href={"/circle/" + circle}>Back to the circle</Link></p></section>;
  const mine = subs.find((x) => x.data.author === me.user.id);
  const local = questions.find((q) => q.data.challenge?.id === id);
  const waiting = members.filter((m) => !subs.some((x) => x.data.author === m.userId));
  const solve = () => go("/question/" + (local?.id ?? createQuestion(lib, {
    title: c.data.title, text: c.data.text, image: c.data.image, course: "", challenge: { circle, id },
  })));
  const peek = () => {
    if (!sure) return setSure(true);
    s.put({ id: submissionId(id, me.user.id), kind: "sub", parent: id, data: { author: me.user.id, name: me.user.name, at: Date.now(), peeked: true } satisfies Submission });
  };
  return (
    <section className="screen challenge">
      <p><Link href={"/circle/" + circle}>Back to the circle</Link></p>
      <h1>{c.data.title}</h1>
      <p>From {c.data.name}, {ago(c.data.at)}</p>
      <div className="prompt">{c.data.text && <p className="q-text">{c.data.text}</p>}{c.data.image && <img src={c.data.image} alt="The problem" />}</div>
      {!mine && (
        <div className="actions">
          <button className="primary big" onClick={solve}>{local ? "Go to your sheet" : "Solve it"}</button>
          <button className="quiet" disabled={link !== "on"} onClick={peek}>{sure ? "Yes, show me. My circle will see I peeked." : "Peek at the solutions instead"}</button>
        </div>
      )}
      <h2>Solutions</h2>
      <div className="solutions">
        {[...subs].sort((a, b) => a.data.at - b.data.at).map((x) => <Solution key={x.id} sub={x.data} mine={x.data.author === me.user.id} />)}
      </div>
      {waiting.length > 0 && <p className="quiet">Still working: {waiting.map((m) => (m.userId === me.user.id ? "you" : m.name)).join(", ")}.</p>}
      {mine && (
        <>
          <h2>Discussion</h2>
          <ul className="comments">
            {[...comments].sort((a, b) => a.data.at - b.data.at).filter((m) => m.data.text).map((m) => <li key={m.id}><strong>{m.data.name}</strong> <small>{ago(m.data.at)}</small><p>{m.data.text}</p></li>)}
          </ul>
          <form className="comment" onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            s.put({ id: newId(), kind: "comment", parent: id, data: { author: me.user.id, name: me.user.name, at: Date.now(), text: text.trim().slice(0, 2000) } satisfies Comment });
            setText("");
          }}>
            <input value={text} onChange={(e) => setText(e.target.value)} aria-label="Comment" placeholder="Why does the second step work?" />
            <button>Post</button>
          </form>
        </>
      )}
    </section>
  );
}

function Solution({ sub, mine }: { sub: Submission; mine: boolean }) {
  const sheets = useMemo(() => (sub.sheets ?? []).map((x) => ({ page: x.page, els: x.els.map((data, i) => ({ id: String(i), data })) })), [sub]);
  return (
    <article className={sub.sealed ? "solution sealed" : "solution"}>
      <header><strong>{mine ? "You" : sub.name}</strong><span>{sub.sealed ? "Handed in" : sub.peeked ? "Peeked" : sub.seconds ? `Took ${clock(sub.seconds)}` : ""}</span></header>
      {sub.sealed ? <p>Sealed until you hand in yours</p>
        : sub.peeked ? <p>Looked without solving</p>
        : <div className="reading">{sheets.map((x, i) => <PageView key={i} space="" page={x.page} els={x.els} width={520} />)}</div>}
      {sheets.length > 1 && <footer>{plural(sheets.length, "sheet")}</footer>}
    </article>
  );
}
