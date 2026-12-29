import { ArrowDown, ArrowLeft, ArrowUp, Copy, FileDown, FilePlus2, ImagePlus, Moon, Palette, PanelLeft, Pencil, Redo2, Settings2, Sun, Trash2, Undo2, UserPlus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "wouter";
import type { Rec } from "../../shared/protocol.ts";
import { InkCanvas, peerColor, type InkHandle } from "../ink/InkCanvas.tsx";
import { Toolbar } from "../ink/Toolbar.tsx";
import { TINTS } from "../ink/render.ts";
import { tools, useTools } from "../ink/tools.ts";
import type { El, PageData, Paper } from "../ink/types.ts";
import { queueDrive, useDrive } from "../lib/drive.ts";
import { addFile } from "../lib/files.ts";
import { newId, nextRev } from "../lib/ids.ts";
import { addPages, importPdf, newPage, sortPages, type Course, type Notebook } from "../lib/model.ts";
import { api, libraryId, refreshMe, useMe } from "../lib/session.ts";
import { useRec, useRecs, useSpace, useStatus, type Space } from "../lib/space.ts";
import { NotebookSettings, PaperPicker, QuestionForm } from "../ui/forms.tsx";
import { PdfDialog } from "../ui/pdf-dialog.tsx";
import { complain, Dialog, ordered, PageView, plural, toast } from "../ui/ui.tsx";

export default function NotebookScreen({ id }: { id: string }) {
  const lib = useSpace(libraryId());
  const s = useSpace(id);
  const me = useMe();
  const book = useRec<Notebook>(lib, id);
  const share = me?.shares.find((x) => x.notebookId === id);
  const pageRecs = useRecs<PageData>(s, "page", "root");
  const pages = useMemo(() => sortPages(pageRecs), [pageRecs]);
  const { loaded, link, role, pending, peers } = useStatus(s);
  const ink = useRef<InkHandle>(null);
  const [at, setAt] = useState(0);
  const [can, setCan] = useState({ undo: false, redo: false });
  const [strip, setStrip] = useState(false);
  const [dialog, setDialog] = useState<"page" | "style" | "share" | "settings" | "pdf" | null>(null);
  const [cut, setCut] = useState<{ image: string; page: Rec<PageData> } | null>(null);
  const [busy, setBusy] = useState("");
  const [tint, setTint] = useState<string | null>(null);
  const { night } = useTools();
  const drive = useDrive();
  const [params] = useSearchParams();
  const course = useRec<Course>(lib, book?.data.course ?? "");
  const title = book?.data.title ?? share?.title ?? "Notebook";
  const mine = !!book;
  const readOnly = role === "view";
  const wanted = params.get("page");

  useEffect(() => {
    if (!lib.get(id)) return;
    lib.patch(id, { opened: Date.now() });
    // Friends may have written here since the last copy. Nothing is sent if nothing changed.
    queueDrive(id);
    return () => queueDrive(id, 3000);
  }, [lib, id]);
  useEffect(() => {
    const i = wanted ? pages.findIndex((p) => p.id === wanted) : -1;
    if (i >= 0) setTimeout(() => ink.current?.goTo(i), 60);
  }, [wanted, pages.length > 0]);

  const orderAfter = (i: number) => {
    const a = pages[i]?.data.order ?? 0, b = pages[i + 1]?.data.order;
    return b === undefined ? a + 1 : (a + b) / 2;
  };
  const paperTint = tint ?? pages[at]?.data.tint ?? TINTS[0];
  const addPage = (paper: Paper) => {
    setDialog(null);
    addPages(s, [newPage(orderAfter(at), paper, paperTint)]);
    setTimeout(() => ink.current?.goTo(at + 1), 60);
  };
  const addPdf = async (file: File) => {
    setBusy("Reading PDF");
    try {
      const last = pages.at(-1)?.data.order ?? 0;
      const added = await importPdf(id, file, last + 1);
      addPages(s, added);
      setDialog(null);
      setTimeout(() => ink.current?.goTo(pages.length), 60);
      toast(`${plural(added.length, "page")} added`);
    } catch (e) {
      complain(e);
    }
    setBusy("");
  };
  const addImage = async (file: Blob) => {
    try {
      const bmp = await createImageBitmap(file).catch(() => { throw new Error("That picture couldn't be opened. Use a JPG, PNG or WebP."); });
      const c = ink.current?.center();
      if (!c) return;
      const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
      const cv = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k));
      cv.getContext("2d")!.drawImage(bmp, 0, 0, cv.width, cv.height);
      const fileId = await addFile(id, await cv.convertToBlob({ type: "image/png" }));
      const w = Math.min(420, bmp.width), h = (w * bmp.height) / bmp.width;
      const { w: pw, h: ph } = c.page.data;
      s.put({
        id: fileId + "i", kind: "el", parent: c.page.id,
        data: { t: "image", file: fileId, w, h, x: Math.max(8, Math.min(pw - w - 8, c.x - w / 2)), y: Math.max(8, Math.min(ph - h - 8, c.y - h / 2)), z: nextRev() } satisfies El,
      });
      toast("Picture added. Use the lasso to move or resize it.");
    } catch (e) {
      complain(e);
    }
  };
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/"));
      if (f && !readOnly && !(e.target as HTMLElement).closest?.("input, textarea")) void addImage(f);
    };
    addEventListener("paste", paste);
    return () => removeEventListener("paste", paste);
  });
  if (!loaded) return null;
  const waiting = !pages.length && !mine;
  return (
    <div className="desk">
      <header className="desk-head">
        <Link href={book?.data.course ? "/course/" + book.data.course : share ? "/circle/" + share.circleId : "/"} className="icon" aria-label="Back"><ArrowLeft /></Link>
        <button className="icon" aria-pressed={strip} aria-label="Pages" title="Pages" onClick={() => setStrip(!strip)}><PanelLeft /></button>
        <h1>{mine ? <button className="rename" title="Rename" aria-description="Rename" onClick={() => setDialog("settings")}><span>{title}</span><Pencil /></button> : title}<small>{pages.length ? `${at + 1} of ${pages.length}` : ""}{course ? `, ${course.data.name}` : share && !mine ? `, from ${share.ownerName}` : ""}</small></h1>
        <div className="people">
          {peers.map((p) => <span key={p.userId} title={p.name + " is here"} style={{ background: peerColor(p.userId) }}>{p.name.slice(0, 1).toUpperCase()}</span>)}
        </div>
        {me && <span className="sync">{busy || drive.busy || (link === "on" ? (pending ? "Syncing" : "Synced") : link === "denied" ? "No longer shared" : "Offline")}</span>}
        {!me && busy && <span className="sync">{busy}</span>}
        <button className="icon" aria-label="Undo" title="Undo" disabled={!can.undo} onClick={() => ink.current?.undo()}><Undo2 /></button>
        <button className="icon" aria-label="Redo" title="Redo" disabled={!can.redo} onClick={() => ink.current?.redo()}><Redo2 /></button>
        {!readOnly && <button className="icon" aria-label="Add page" title="Add page" onClick={() => { setTint(null); setDialog("page"); }}><FilePlus2 /></button>}
        {!readOnly && <button className="icon" aria-label="Page colour and lines" title="Page colour and lines" disabled={!pages[at]} onClick={() => setDialog("style")}><Palette /></button>}
        {!readOnly && (
          <label className="icon" title="Add picture"><ImagePlus /><input type="file" accept="image/*" className="sr" aria-label="Add picture" onChange={(e) => { const f = e.target.files?.[0]; if (f) void addImage(f); e.target.value = ""; }} /></label>
        )}
        <button className="icon" aria-label="Make a PDF" title="Make a PDF" disabled={!pages.length} onClick={() => setDialog("pdf")}><FileDown /></button>
        <button className="icon" aria-label={night ? "Light paper" : "Night mode"} title={night ? "Light paper" : "Night mode"} onClick={() => tools.set({ night: !night })}>{night ? <Sun /> : <Moon />}</button>
        {mine && <button className="icon" aria-label="Share" title="Share" onClick={() => setDialog("share")}><UserPlus /></button>}
        {mine && <button className="icon" aria-label="Details" title="Details" onClick={() => setDialog("settings")}><Settings2 /></button>}
      </header>
      <div className="desk-body">
        {strip && <Strip s={s} pages={pages} at={at} readOnly={readOnly} go={(i) => ink.current?.goTo(i)} />}
        <div className="surface">
          {waiting
            ? <p className="waiting">{link === "denied" ? "This notebook isn't shared with you any more." : "Fetching this notebook. It needs a connection the first time."}</p>
            : <InkCanvas ref={ink} space={s} pages={pages} viewKey={id} readOnly={readOnly} onPage={setAt}
                onHistory={(undo, redo) => setCan({ undo, redo })} onCut={(image, page) => setCut({ image, page })} />}
          {!readOnly && !waiting && <Toolbar cut />}
          {readOnly && !waiting && <p className="view-only">You can read this notebook but not write in it.</p>}
        </div>
      </div>
      {dialog === "page" && (
        <Dialog wide title="Add a page" onClose={() => setDialog(null)}>
          <PaperPicker value={null} onChange={addPage} tint={paperTint} onTint={setTint} />
          <label className="field"><span>Or add the pages of a PDF at the end</span><input type="file" accept="application/pdf" disabled={!!busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void addPdf(f); }} /></label>
        </Dialog>
      )}
      {dialog === "style" && pages[at] && <PageStyle s={s} pages={pages} at={at} onClose={() => setDialog(null)} />}
      {dialog === "settings" && book && <NotebookSettings id={id} data={book.data} onClose={() => setDialog(null)} />}
      {dialog === "pdf" && <PdfDialog s={s} title={title} book={book?.data} pages={pages} at={at} onClose={() => setDialog(null)} />}
      {dialog === "share" && <ShareDialog id={id} title={title} onClose={() => setDialog(null)} />}
      {cut && (
        <QuestionForm stay course={book?.data.course ?? ""} image={cut.image} onClose={() => setCut(null)}
          from={{ notebook: id, page: cut.page.id, label: `${title}, page ${pages.findIndex((p) => p.id === cut.page.id) + 1}` }} />
      )}
    </div>
  );
}

/** Changes the page being looked at. Each tap shows on the page straight away. */
function PageStyle({ s, pages, at, onClose }: { s: Space; pages: Rec<PageData>[]; at: number; onClose: () => void }) {
  // Hold on to the page that was open, in case a friend adds or moves one meanwhile.
  const [id] = useState(pages[at].id);
  const page = pages.find((p) => p.id === id);
  if (!page) return null;
  const plain = pages.filter((p) => !p.data.file);
  const { paper, tint } = page.data;
  return (
    <Dialog wide title={`Page ${pages.indexOf(page) + 1} colour and lines`} onClose={onClose}>
      {page.data.file ? <p>This page came from a PDF or a picture, so its background can't be changed.</p> : (
        <>
          <PaperPicker value={paper} onChange={(paper) => s.patch(id, { paper })} tint={tint ?? TINTS[0]} onTint={(t) => s.patch(id, { tint: t === TINTS[0] ? undefined : t })} />
          <p className="hint">Your writing stays where it is.</p>
          <footer>
            {plain.length > 1 && <button onClick={() => {
              s.put(...plain.map((p) => ({ id: p.id, kind: p.kind, parent: p.parent, data: { ...p.data, paper, tint } })));
              toast(`All ${plain.length} pages changed`);
              onClose();
            }}>Use on all {plain.length} pages</button>}
            <button className="primary" onClick={onClose}>Done</button>
          </footer>
        </>
      )}
    </Dialog>
  );
}

function Strip({ s, pages, at, readOnly, go }: { s: Space; pages: Rec<PageData>[]; at: number; readOnly: boolean; go: (i: number) => void }) {
  const move = (i: number, by: -1 | 1) => {
    const j = i + by;
    if (!pages[j]) return;
    const beyond = pages[j + by]?.data.order ?? pages[j].data.order + by * 2;
    s.patch(pages[i].id, { order: (pages[j].data.order + beyond) / 2 });
  };
  const remove = (i: number) => {
    const p = pages[i];
    const els = s.list<El>("el", p.id);
    if (els.length && !confirm(`Delete page ${i + 1} and everything on it?`)) return;
    s.remove(p.id, ...els.map((e) => e.id));
  };
  const copy = (i: number) => {
    const p = pages[i], next = pages[i + 1]?.data.order ?? p.data.order + 2, to = newId();
    s.put({ id: to, kind: "page", parent: "root", data: { ...p.data, order: (p.data.order + next) / 2 } },
      ...s.list<El>("el", p.id).map((e) => ({ id: newId(), kind: "el", parent: to, data: e.data })));
  };
  return (
    <aside className="strip" aria-label="Pages">
      {pages.map((p, i) => (
        <figure key={p.id} className={i === at ? "here" : ""}>
          <button onClick={() => go(i)} aria-label={`Go to page ${i + 1}`}><Thumb s={s} p={p} /></button>
          <figcaption>
            {i + 1}
            {!readOnly && i === at && (
              <span>
                <button className="icon" aria-label="Move page up" disabled={!i} onClick={() => move(i, -1)}><ArrowUp /></button>
                <button className="icon" aria-label="Move page down" disabled={i === pages.length - 1} onClick={() => move(i, 1)}><ArrowDown /></button>
                <button className="icon" aria-label="Duplicate page" onClick={() => copy(i)}><Copy /></button>
                <button className="icon danger" aria-label="Delete page" disabled={pages.length < 2} onClick={() => remove(i)}><Trash2 /></button>
              </span>
            )}
          </figcaption>
        </figure>
      ))}
    </aside>
  );
}
function Thumb({ s, p }: { s: Space; p: Rec<PageData> }) {
  const recs = useRecs<El>(s, "el", p.id);
  const els = useMemo(() => ordered(recs), [recs]);
  return <PageView space={s.id} page={p.data} els={els} width={128} />;
}

function ShareDialog({ id, title, onClose }: { id: string; title: string; onClose: () => void }) {
  const me = useMe();
  const [busy, setBusy] = useState(false);
  if (!me) return <Dialog title="Share this notebook" onClose={onClose}><p>Sharing needs an account, so friends know who it's from.</p><footer><Link className="button primary" href="/account">Create an account</Link></footer></Dialog>;
  const set = async (circleId: string, role: string) => {
    setBusy(true);
    try {
      await api("/share", { notebookId: id, circleId, role: role || null, title });
      await refreshMe();
      toast(role ? "Notebook shared" : "Notebook no longer shared");
    } catch (e) {
      complain(e);
    }
    setBusy(false);
  };
  return (
    <Dialog title="Share this notebook" onClose={onClose}>
      {!me.circles.length && <><p>Notebooks are shared with a circle: a small group of friends who joined with your code.</p><footer><Link className="button primary" href="/circles">Start a circle</Link></footer></>}
      <ul className="shares">
        {me.circles.map((c) => (
          <li key={c.id}>
            <span>{c.name}<small>{plural(c.members.length, "member")}</small></span>
            <select aria-label={`Access for ${c.name}`} disabled={busy} value={me.shares.find((x) => x.circleId === c.id && x.notebookId === id)?.role ?? ""} onChange={(e) => void set(c.id, e.target.value)}>
              <option value="">Not shared</option><option value="view">Can read</option><option value="edit">Can write</option>
            </select>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
