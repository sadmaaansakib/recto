import { CloudOff, LibraryBig, Plus, Search as SearchIcon, UserRound, UsersRound } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { Link, Route, Switch, useLocation, useRoute } from "wouter";
import type { Course } from "./lib/model.ts";
import { dueQuestions } from "./lib/model.ts";
import { libraryId, useBooted, useExpired, useMe } from "./lib/session.ts";
import { useRecs, useSpace, useStatus } from "./lib/space.ts";
import { Account } from "./screens/Account.tsx";
import { ChallengeScreen, CircleScreen, CirclesScreen, JoinScreen } from "./screens/Circles.tsx";
import { CourseScreen } from "./screens/Course.tsx";
import { SearchDialog } from "./screens/Search.tsx";
import { Today } from "./screens/Today.tsx";
import { CourseForm } from "./ui/forms.tsx";
import { Toasts } from "./ui/ui.tsx";

/** A tab left open through an update can be missing a screen. Reloading gets the new one; once a minute at most. */
function refresh(e: unknown): Promise<never> {
  const last = Number(sessionStorage.getItem("recto-refreshed"));
  if (!navigator.onLine || Date.now() - last < 60_000) throw e;
  sessionStorage.setItem("recto-refreshed", String(Date.now()));
  location.reload();
  return new Promise(() => {});
}
const NotebookScreen = lazy(() => import("./screens/Notebook.tsx").catch(refresh));
const QuestionScreen = lazy(() => import("./screens/Question.tsx").catch(refresh));

export function App() {
  const booted = useBooted();
  if (!booted) return null;
  return <Shell key={libraryId()} />;
}

function Shell() {
  const lib = useSpace(libraryId());
  const { loaded } = useStatus(lib);
  const [searching, setSearching] = useState(false);
  const [nb] = useRoute("/notebook/:id/*?");
  const [qn] = useRoute("/question/:id");
  const writing = nb || qn;
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setSearching(true); }
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, []);
  if (!loaded) return null;
  return (
    <div className={writing ? "shell writing" : "shell"}>
      {!writing && <Rail onSearch={() => setSearching(true)} />}
      <main>
        <Suspense fallback={null}>
          <Switch>
            <Route path="/" component={Today} />
            <Route path="/course/:id">{(p) => <CourseScreen key={p.id} id={p.id} />}</Route>
            <Route path="/notebook/:id">{(p) => <NotebookScreen key={p.id} id={p.id} />}</Route>
            <Route path="/question/:id">{(p) => <QuestionScreen key={p.id} id={p.id} />}</Route>
            <Route path="/circles" component={CirclesScreen} />
            <Route path="/join/:code">{(p) => <JoinScreen code={p.code} />}</Route>
            <Route path="/circle/:id">{(p) => <CircleScreen key={p.id} id={p.id} />}</Route>
            <Route path="/circle/:id/:challenge">{(p) => <ChallengeScreen key={p.challenge} circle={p.id} id={decodeURIComponent(p.challenge)} />}</Route>
            <Route path="/account" component={Account} />
            <Route><section className="screen"><h1>Nothing here</h1><p><Link href="/">Go to Today</Link></p></section></Route>
          </Switch>
        </Suspense>
      </main>
      {searching && <SearchDialog onClose={() => setSearching(false)} />}
      <Toasts />
    </div>
  );
}

function Rail({ onSearch }: { onSearch: () => void }) {
  const lib = useSpace(libraryId());
  const courses = useRecs<Course>(lib, "course");
  useRecs(lib, "question");
  const me = useMe();
  const expired = useExpired();
  const { link, pending } = useStatus(lib);
  const [adding, setAdding] = useState(false);
  const due = dueQuestions(lib).length;
  return (
    <nav className="rail" aria-label="Main">
      <Link href="/" className="brand">Recto</Link>
      <div className="rail-main">
        <Item href="/" icon={<LibraryBig />} label="Today" badge={due} />
        <Item href="/circles" icon={<UsersRound />} label="Circles" also="/circle/" />
        <button className="rail-item" onClick={onSearch}><SearchIcon />Search</button>
        <Item href="/account" icon={<UserRound />} label={me ? me.user.name : "Sign in"} />
      </div>
      <div className="rail-courses">
        <header><h2>Courses</h2><button className="icon" aria-label="New course" title="New course" onClick={() => setAdding(true)}><Plus /></button></header>
        {[...courses].sort((a, b) => a.data.name.localeCompare(b.data.name)).map((c) => (
          <Item key={c.id} href={"/course/" + c.id} icon={<i className="spine" style={{ background: c.data.color }} />} label={c.data.name} />
        ))}
      </div>
      <p className="rail-status">
        {expired ? <Link href="/account">Sign in again to keep syncing</Link>
          : !me ? "Saved on this device"
          : link === "on" ? (pending ? "Syncing" : "Synced")
          : <><CloudOff />Offline. Changes are saved here.</>}
      </p>
      {adding && <CourseForm onClose={() => setAdding(false)} />}
    </nav>
  );
}

function Item({ href, icon, label, badge, also }: { href: string; icon: React.ReactNode; label: string; badge?: number; also?: string }) {
  const [at] = useLocation();
  const here = at === href || (also ? at.startsWith(also) : false);
  return (
    <Link href={href} className="rail-item" aria-current={here ? "page" : undefined}>
      {icon}<span>{label}</span>{badge ? <b aria-label={`${badge} due`}>{badge}</b> : null}
    </Link>
  );
}
