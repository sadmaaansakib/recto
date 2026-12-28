import { useState } from "react";
import { signIn, signOut, unsynced, useExpired, useMe } from "../lib/session.ts";
import { DriveCard } from "../ui/drive-card.tsx";
import { complain, Dialog, Field, plural } from "../ui/ui.tsx";

export function Account() {
  const me = useMe();
  const expired = useExpired();
  const [leaving, setLeaving] = useState<number | null>(null);
  if (!me || expired)
    return (
      <section className="screen narrow">
        <h1>{expired ? "Sign in again" : "Your account"}</h1>
        <p>{expired ? "Your session ended. Your notes are still on this device and will sync once you're back in." : "Your notes already work on this device. An account adds your other devices, a copy online, and circles with friends."}</p>
        <SignIn initial={expired ? "signin" : "signup"} />
      </section>
    );
  return (
    <section className="screen narrow">
      <h1>{me.user.name}</h1>
      <p>Notes sync to every device where you sign in.</p>
      <DriveCard />
      <button onClick={async () => { const n = await unsynced(); n ? setLeaving(n) : void signOut(); }}>Sign out</button>
      <p className="hint">Signing out removes your notes from this device. They stay in your account.</p>
      {leaving !== null && (
        <Dialog title="Some work hasn't synced" onClose={() => setLeaving(null)}>
          <p>{plural(leaving, "change")} exist only on this device. Go online and wait for “Synced” to keep them.</p>
          <footer><button className="danger" onClick={() => void signOut()}>Sign out and lose them</button><button className="primary" onClick={() => setLeaving(null)}>Stay signed in</button></footer>
        </Dialog>
      )}
    </section>
  );
}

export function SignIn({ initial = "signup" }: { initial?: "signup" | "signin" }) {
  const [mode, setMode] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [needsCode, setNeedsCode] = useState(false);
  const [f, set] = useState({ handle: "", name: "", password: "", code: "" });
  const up = mode === "signup";
  return (
    <form className="card" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      try {
        await signIn(mode, f);
      } catch (err: any) {
        if (err?.body?.needsCode) setNeedsCode(true);
        complain(err);
        setBusy(false);
      }
    }}>
      {up && <Field label="Your name" hint="Friends in your circles see this."><input required maxLength={40} autoComplete="name" value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} /></Field>}
      <Field label="Username"><input required minLength={3} maxLength={24} autoCapitalize="none" autoCorrect="off" autoComplete="username" value={f.handle} onChange={(e) => set({ ...f, handle: e.target.value })} /></Field>
      <Field label="Password" hint={up ? "At least 10 characters. It can't be reset, so save it in your password manager." : undefined}>
        <input required type="password" minLength={up ? 10 : 1} autoComplete={up ? "new-password" : "current-password"} value={f.password} onChange={(e) => set({ ...f, password: e.target.value })} />
      </Field>
      {up && needsCode && <Field label="Sign-up code"><input required value={f.code} onChange={(e) => set({ ...f, code: e.target.value })} /></Field>}
      <footer>
        <button type="button" className="quiet" onClick={() => setMode(up ? "signin" : "signup")}>{up ? "I have an account" : "Create an account"}</button>
        <button className="primary" disabled={busy}>{up ? "Create account" : "Sign in"}</button>
      </footer>
    </form>
  );
}
