import { useEffect, useState } from "react";
import { useSearchParams } from "wouter";
import { driveEverything, useDrive } from "../lib/drive.ts";
import { api, refreshMe, useMe } from "../lib/session.ts";
import { ago, complain, Dialog, Field, toast } from "./ui.tsx";

export function DriveCard() {
  const me = useMe();
  const { busy, error, last } = useDrive();
  const [setup, setSetup] = useState(false);
  const [params, setParams] = useSearchParams();
  const back = params.get("drive");
  useEffect(() => {
    if (!back) return;
    setParams({}, { replace: true });
    if (back !== "on") return toast("Google Drive wasn't connected. Check the setup, then try again.", true);
    toast("Google Drive connected");
    void refreshMe().then(driveEverything);
  }, [back]);
  const d = me?.drive;
  if (!d) return null;
  return (
    <section className="card">
      <h2>Google Drive</h2>
      {d.on ? (
        <>
          <p>A PDF of each notebook is kept in a folder called Recto, sorted by course. It updates about a minute after you stop writing.</p>
          <p className="hint" role="status">{busy || error || (last ? `Last saved ${ago(last)}` : "Nothing saved from this device yet")}</p>
          <footer>
            <button className="quiet" onClick={async () => { try { await api("/drive/disconnect", {}); await refreshMe(); toast("Google Drive disconnected. The PDFs stay there."); } catch (e) { complain(e); } }}>Disconnect</button>
            <button className="primary" disabled={!!busy} onClick={() => void driveEverything()}>Save all notebooks now</button>
          </footer>
        </>
      ) : d.ready ? (
        <>
          <p>Keep a PDF of every notebook in your own Google Drive. Recto can only see the files it puts there.</p>
          <footer>
            {d.admin && <button className="quiet" onClick={() => setSetup(true)}>Change setup</button>}
            <a className="button primary" href="/api/drive/connect">Connect Google Drive</a>
          </footer>
        </>
      ) : d.admin ? (
        <>
          <p>Keep a PDF of every notebook in Google Drive. Google needs a one-time setup first, which takes about ten minutes on a computer.</p>
          <footer><button className="primary" onClick={() => setSetup(true)}>Set up Google Drive</button></footer>
        </>
      ) : <p>Google Drive isn't set up yet. Ask the person who runs this copy of Recto.</p>}
      {setup && <SetUp onClose={() => setSetup(false)} />}
    </section>
  );
}

function SetUp({ onClose }: { onClose: () => void }) {
  const [f, set] = useState({ id: "", secret: "" });
  const [busy, setBusy] = useState(false);
  const site = location.origin, back = site + "/api/drive/callback";
  const google = (path: string, text: string) => <a href={"https://console.cloud.google.com/" + path} target="_blank" rel="noreferrer">{text}</a>;
  return (
    <Dialog title="Set up Google Drive" onClose={onClose}>
      <ol className="steps">
        <li>{google("projectcreate", "Create a Google Cloud project")}. Call it Recto. It's free and needs no card.</li>
        <li>{google("apis/library/drive.googleapis.com", "Open the Google Drive API")} and press Enable.</li>
        <li>{google("auth/overview", "Open Google Auth Platform")} and press Get started. Name the app Recto, use your own email, and choose External.</li>
        <li>{google("auth/audience", "Open Audience")} and press Publish app. Without this, Google disconnects you every 7 days.</li>
        <li>{google("auth/clients/create", "Create a client")}. Choose Web application, and under Authorised redirect URIs add:<code>{back}</code>
          <button type="button" onClick={() => void navigator.clipboard.writeText(back).then(() => toast("Address copied"), complain)}>Copy address</button></li>
        <li>Google shows a client ID and a client secret. Paste both here.</li>
      </ol>
      <form onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await api("/drive/setup", f);
          await refreshMe();
          toast("Saved. Now connect your Drive.");
          onClose();
        } catch (err) {
          complain(err);
          setBusy(false);
        }
      }}>
        <Field label="Client ID"><input required autoComplete="off" value={f.id} onChange={(e) => set({ ...f, id: e.target.value })} placeholder="1234-abcd.apps.googleusercontent.com" /></Field>
        <Field label="Client secret" hint="Kept on your server. Nobody using the app can see it."><input required type="password" autoComplete="off" value={f.secret} onChange={(e) => set({ ...f, secret: e.target.value })} /></Field>
        <footer><button className="primary" disabled={busy}>Save setup</button></footer>
      </form>
    </Dialog>
  );
}
