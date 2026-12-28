import { useSyncExternalStore } from "react";
import type { El, PageData } from "../ink/types.ts";
import { exportPdf, fileName } from "./export.ts";
import { sortPages, type Course, type Notebook } from "./model.ts";
import { api, ApiError, libraryId, refreshMe, session } from "./session.ts";
import { onWrite, openSpace, type Space } from "./space.ts";

/**
 * Keeps a PDF of each notebook in the person's Google Drive, as
 * Recto / course / notebook.pdf. The PDF is made on this device and goes
 * straight to Google; the server only hands out short-lived access.
 */
const API = "https://www.googleapis.com/drive/v3/files";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const FOLDER = "application/vnd.google-apps.folder";
const KEY = "recto-drive-queue";
/** Wait for a pause in the writing, so making a PDF never competes with the pen. */
const QUIET = 45_000;

type State = { busy: string; error: string; last: number };
let state: State = { busy: "", error: "", last: Number(localStorage.getItem("recto-drive-last")) || 0 };
const subs = new Set<() => void>();
const set = (p: Partial<State>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };
export const useDrive = () => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => state);

const readQueue = (): string[] => JSON.parse(localStorage.getItem(KEY) ?? "[]");
const saveQueue = (q: string[]) => localStorage.setItem(KEY, JSON.stringify(q));
const on = () => !!session.me?.drive?.on;

let timer: ReturnType<typeof setTimeout> | undefined;
let wrote = 0;
/** Notes that a notebook changed. It is remembered even if the app closes before the copy is made. */
export function queueDrive(id: string, wait = QUIET) {
  if (!on()) return;
  const q = readQueue();
  if (!q.includes(id)) saveQueue([...q, id]);
  clearTimeout(timer);
  timer = setTimeout(() => void run(), wait);
}
export function startDrive() {
  onWrite((space) => {
    if (!space.startsWith("n_") || !on()) return;
    wrote = Date.now();
    if (openSpace(libraryId()).get(space)) queueDrive(space);
  });
  addEventListener("online", () => void run());
  if (on() && readQueue().length) timer = setTimeout(() => void run(), 5000);
}
export async function driveEverything() {
  const lib = openSpace(libraryId());
  await lib.ready;
  for (const n of lib.list<Notebook>("notebook")) queueDrive(n.id, 0);
}

class Interrupted extends Error {}

let running = false;
async function run() {
  if (running || !on() || !navigator.onLine) return;
  running = true;
  let retry = 0;
  try {
    // One tab at a time, so a notebook never ends up with two files.
    await navigator.locks.request("recto-drive", async () => {
      set({ error: "" });
      for (const id of readQueue()) {
        const started = Date.now();
        try {
          await driveNotebook(id, () => { if (wrote > started) throw new Interrupted(); });
          saveQueue(readQueue().filter((x) => x !== id));
        } catch (e) {
          if (e instanceof Interrupted) { retry = QUIET; break; }
          retry = 5 * 60_000;
          seen.clear(); // a folder may have been deleted; look again next time
          set({ error: e instanceof Error ? e.message : String(e) });
          if (e instanceof ApiError || !on()) break;
        }
      }
    });
  } finally {
    running = false;
    set({ busy: "" });
  }
  if (retry && on()) { clearTimeout(timer); timer = setTimeout(() => void run(), retry); }
}

let access = { token: "", expires: 0 };
async function token() {
  if (access.expires - Date.now() < 120_000) {
    try {
      access = await api("/drive/token", {});
    } catch (e) {
      if (e instanceof ApiError && e.body?.reconnect) await refreshMe();
      throw e;
    }
  }
  return access.token;
}
async function google(url: string, init: RequestInit = {}): Promise<{ status: number; body: any; headers: Headers }> {
  const go = async () => fetch(url, { ...init, headers: { ...init.headers, authorization: "Bearer " + (await token()) } });
  let r: Response;
  try {
    r = await go();
    if (r.status === 401) { access.expires = 0; r = await go(); }
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new Error("Google Drive couldn't be reached. It will be tried again.");
  }
  const body = await r.json().catch(() => null);
  if (!r.ok && r.status !== 404) {
    const why = body?.error?.errors?.[0]?.reason;
    throw new Error(
      why === "storageQuotaExceeded" ? "Your Google Drive is full."
      : why === "accessNotConfigured" ? "The Google Drive API isn't turned on for your Google Cloud project."
      : `Google Drive refused the copy (${r.status}). It will be tried again.`);
  }
  return { status: r.status, body, headers: r.headers };
}
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "content-type": "application/json; charset=UTF-8" }, body: JSON.stringify(body) });
/** Whether a file is still there and not in the bin. */
async function alive(id?: string) {
  if (!id) return false;
  const r = await google(`${API}/${id}?fields=trashed`);
  return r.status === 200 && !r.body.trashed;
}
const create = async (meta: object): Promise<string> => {
  const r = await google(`${API}?fields=id`, json("POST", meta));
  if (!r.body?.id) throw new Error("Google Drive didn't accept the file. It will be tried again.");
  return r.body.id;
};

const seen = new Set<string>();
async function folderFor(lib: Space, courseId: string) {
  const top = lib.get<{ folder: string }>("drive")?.data.folder;
  let root = top ?? "";
  if (!seen.has(root)) {
    if (!(await alive(root))) {
      root = await create({ name: "Recto", mimeType: FOLDER });
      lib.put({ id: "drive", kind: "drive", parent: "", data: { folder: root } });
    }
    seen.add(root);
  }
  const course = lib.get<Course>(courseId);
  if (!course) return root;
  let folder = course.data.driveFolder ?? "";
  if (!seen.has(folder)) {
    if (!(await alive(folder))) {
      folder = await create({ name: fileName(course.data.name), mimeType: FOLDER, parents: [root] });
      lib.patch(courseId, { driveFolder: folder });
    }
    seen.add(folder);
  }
  return folder;
}

export async function driveNotebook(id: string, check: () => void = () => {}) {
  const lib = openSpace(libraryId());
  await lib.ready;
  if (!(await lib.upToDate())) throw new Error("Your library hasn't finished syncing. Drive will be tried again.");
  const book = lib.get<Notebook>(id);
  if (!book) return;
  const s = openSpace(id);
  const release = s.acquire();
  try {
    await s.ready;
    // An out-of-date device must not replace a newer copy.
    if (!(await s.upToDate())) throw new Error("This notebook hasn't finished syncing. Its Drive copy will be tried again.");
    const pages = sortPages(s.list<PageData>("page", "root"));
    if (!pages.length) return;
    let rev = 0;
    for (const r of s.recs.values()) rev = Math.max(rev, r.rev);
    const title = book.data.title, name = fileName(title) + ".pdf", had = book.data.drive;
    set({ busy: `Saving ${title} to Drive` });
    const folder = await folderFor(lib, book.data.course);
    const there = await alive(had?.file);
    if (there && had!.rev >= rev && had!.name === name && had!.folder === folder) return;

    let file = there ? had!.file : "";
    if (!there || had!.rev < rev) {
      const pdf = await exportPdf(id, pages.map((p) => ({ page: p.data, els: s.list<El>("el", p.id).slice().sort((a, b) => a.data.z - b.data.z) })), {}, check);
      if (!file) file = await create({ name, mimeType: "application/pdf", parents: [folder] });
      // Remember the file before filling it, so a dropped connection doesn't leave a second one behind.
      if (!there) lib.patch(id, { drive: { file, folder, name, rev: 0 } });
      await upload(file, pdf);
    }
    if (there && (had!.name !== name || had!.folder !== folder))
      await google(`${API}/${file}?` + new URLSearchParams(had!.folder === folder ? {} : { addParents: folder, removeParents: had!.folder }), json("PATCH", { name }));
    lib.patch(id, { drive: { file, folder, name, rev } });
    set({ last: Date.now() });
    localStorage.setItem("recto-drive-last", String(state.last));
  } finally {
    release();
  }
}

async function upload(file: string, pdf: Blob) {
  const type = { "content-type": "application/pdf" };
  if (pdf.size <= 5_000_000) {
    const r = await google(`${UPLOAD}/${file}?uploadType=media`, { method: "PATCH", headers: type, body: pdf });
    if (r.status === 404) throw new Error("The Drive copy disappeared while saving. It will be tried again.");
    return;
  }
  // Google wants bigger files in two steps: ask for an address, then send to it.
  const r = await google(`${UPLOAD}/${file}?uploadType=resumable`, { method: "PATCH", headers: { "x-upload-content-type": "application/pdf" } });
  const to = r.headers.get("location");
  if (!to) throw new Error("Google Drive didn't accept the file. It will be tried again.");
  await google(to, { method: "PUT", headers: type, body: pdf });
}
export const driveLink = (file: string) => `https://drive.google.com/file/d/${file}/view`;
