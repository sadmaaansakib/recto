import { useRef, useState } from "react";
import { Link } from "wouter";
import type { Rec } from "../../shared/protocol.ts";
import type { El, PageData } from "../ink/types.ts";
import { driveLink, driveNotebook } from "../lib/drive.ts";
import { download, exportPdf, fileName } from "../lib/export.ts";
import type { Notebook } from "../lib/model.ts";
import { parseRange } from "../lib/range.ts";
import { useMe } from "../lib/session.ts";
import type { Space } from "../lib/space.ts";
import { complain, Dialog, ordered, plural, toast } from "./ui.tsx";

export function PdfDialog({ s, title, book, pages, at, onClose }: {
  s: Space; title: string; book?: Notebook; pages: Rec<PageData>[]; at: number; onClose: () => void;
}) {
  const me = useMe();
  const [which, setWhich] = useState<"all" | "this" | "some">("all");
  const [range, setRange] = useState("");
  const [plain, setPlain] = useState(false);
  const [noTape, setNoTape] = useState(false);
  const [busy, setBusy] = useState("");
  const [done, setDone] = useState<File | null>(null);
  const open = useRef(true);
  const close = () => { open.current = false; onClose(); };

  const make = async () => {
    const list = which === "all" ? pages.map((_, i) => i + 1) : which === "this" ? [at + 1] : parseRange(range, pages.length);
    if (!list) return toast(`Type page numbers from 1 to ${pages.length}, like 1-3, 5.`, true);
    try {
      const blob = await exportPdf(s.id, list.map((n) => ({ page: pages[n - 1].data, els: ordered(s.list<El>("el", pages[n - 1].id)) })), { plain, noTape }, (n) => {
        if (!open.current) throw new Error("");
        setBusy(`Page ${n} of ${list.length}`);
      });
      setDone(new File([blob], fileName(title) + ".pdf", { type: "application/pdf" }));
    } catch (e) {
      if (open.current) complain(e);
    }
    setBusy("");
  };
  const share = async (file: File) => {
    try { await navigator.share({ files: [file] }); } catch (e) { if ((e as Error).name !== "AbortError") complain(e); }
  };
  const toDrive = async () => {
    setBusy("Saving to Drive");
    try { await driveNotebook(s.id); toast("Saved to Google Drive"); } catch (e) { complain(e); }
    setBusy("");
  };

  if (done)
    return (
      <Dialog title="Your PDF is ready" onClose={close}>
        <p>{done.name}, {done.size < 1e6 ? `${Math.ceil(done.size / 1e3)} KB` : `${(done.size / 1e6).toFixed(1)} MB`}</p>
        <footer>
          <button className="quiet" onClick={() => setDone(null)}>Change it</button>
          {navigator.canShare?.({ files: [done] }) && <button onClick={() => void share(done)}>Share</button>}
          <button className="primary" onClick={() => { download(done, done.name); close(); }}>Save PDF</button>
        </footer>
      </Dialog>
    );
  return (
    <Dialog title="Make a PDF" onClose={close}>
      <div className="field">
        <span id="which">Pages</span>
        <div className="segments" role="radiogroup" aria-labelledby="which">
          {([["all", `All ${pages.length}`], ["this", `Page ${at + 1}`], ["some", "Choose"]] as const).map(([id, name]) => <button key={id} role="radio" aria-checked={which === id} onClick={() => setWhich(id)}>{name}</button>)}
        </div>
      </div>
      {which === "some" && <label className="field"><span>Page numbers</span><input autoFocus value={range} placeholder="1-3, 5" inputMode="text" onChange={(e) => setRange(e.target.value)} /></label>}
      <label className="check-row"><input type="checkbox" checked={plain} onChange={(e) => setPlain(e.target.checked)} /><span>Plain white pages<small>Leaves out lines and paper colour, which saves ink when you print.</small></span></label>
      <label className="check-row"><input type="checkbox" checked={noTape} onChange={(e) => setNoTape(e.target.checked)} /><span>Take the tape off<small>Shows what you covered up.</small></span></label>
      <footer><button className="primary" disabled={!!busy} onClick={() => void make()}>{busy || "Make PDF"}</button></footer>
      {book && (
        <section className="drive-line">
          <h3>Google Drive</h3>
          {me?.drive?.on ? (
            <>
              <p className="hint">{book.drive?.rev ? <>A PDF of the whole notebook is kept in <a href={driveLink(book.drive.file)} target="_blank" rel="noreferrer">your Drive</a>. It updates by itself after you write.</> : `All ${plural(pages.length, "page")} will be saved to your Drive by themselves after you write.`}</p>
              <button disabled={!!busy} onClick={() => void toDrive()}>Save to Drive now</button>
            </>
          ) : <p className="hint"><Link href="/account">Connect Google Drive</Link> to keep a PDF of every notebook there.</p>}
        </section>
      )}
    </Dialog>
  );
}
