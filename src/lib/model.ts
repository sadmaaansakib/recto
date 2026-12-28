import type { Rec } from "../../shared/protocol.ts";
import type { El, PageData, Paper } from "../ink/types.ts";
import { addFile } from "./files.ts";
import { newId, nextRev } from "./ids.ts";
import { openSpace, type Space } from "./space.ts";
import { day, review, type Grade, type Schedule } from "./srs.ts";

export type Course = { name: string; code: string; color: string; exam?: string; driveFolder?: string };
export type Notebook = { title: string; course: string; paper: Paper; opened: number; pages?: number;
  /** The copy of this notebook in Google Drive, and the newest change it includes. */
  drive?: { file: string; folder: string; name: string; rev: number };
};
export type Question = {
  title: string;
  course: string;
  /** Typed question, or a picture cut from a page, or both. */
  text?: string;
  image?: string;
  answer?: string;
  /** Space holding every attempt at this question. */
  space: string;
  from?: { notebook: string; page: string; label: string };
  challenge?: { circle: string; id: string };
  schedule?: Schedule;
  attempts: number;
  created: number;
};
export type Attempt = { started: number; seconds: number; grade?: Grade; done?: number };

export type Challenge = { author: string; name: string; at: number; title: string; text?: string; image?: string };
export type Submission = {
  author: string; name: string; at: number;
  sealed?: boolean; peeked?: boolean; seconds?: number;
  sheets?: { page: PageData; els: El[] }[];
};
export type Comment = { author: string; name: string; at: number; text?: string; sealed?: boolean };

export const COLORS = ["#2456c4", "#c4352b", "#1f7a4d", "#8a3ea8", "#c26a00", "#0f7f8c", "#b0286e", "#4a5568"];
export const A4 = { w: 794, h: 1123 };

export const newPage = (order: number, paper: Paper, tint?: string): PageData =>
  ({ order, ...A4, paper, ...(tint && tint !== "#ffffff" ? { tint } : {}) });
const pageDraft = (data: PageData) => ({ id: newId(), kind: "page", parent: "root", data });

export const sortPages = (pages: Rec<PageData>[]) =>
  [...pages].sort((a, b) => a.data.order - b.data.order || (a.id < b.id ? -1 : 1));

export function createCourse(lib: Space, c: Course) {
  return lib.put({ id: newId(), kind: "course", parent: "", data: c })[0].id;
}

export function createNotebook(lib: Space, title: string, course: string, paper: Paper, pages?: PageData[], id = newId("n_")) {
  openSpace(id).put(...(pages ?? [newPage(1, paper)]).map(pageDraft));
  const data: Notebook = { title, course, paper, opened: Date.now() };
  lib.put({ id, kind: "notebook", parent: "", data });
  return id;
}

/** Turns a PDF into pages you can write on. Its text is kept so search can find it. */
export async function importPdf(space: string, file: File, startOrder: number): Promise<PageData[]> {
  const { readPdf } = await import("./pdf.ts");
  const info = await readPdf(file);
  const fileId = await addFile(space, new Blob([await file.arrayBuffer()], { type: "application/pdf" }));
  return info.map((p, i) => ({ order: startOrder + i, w: p.w, h: p.h, paper: "blank", file: fileId, pdfPage: i + 1, text: p.text }));
}
export const addPages = (s: Space, pages: PageData[]) => s.put(...pages.map(pageDraft)).map((r) => r.id);

export function createQuestion(lib: Space, q: Pick<Question, "title" | "course"> & Partial<Question>) {
  const data: Question = { attempts: 0, created: Date.now(), space: newId("n_"), ...q };
  return lib.put({ id: newId(), kind: "question", parent: "", data })[0].id;
}

/** A clean sheet every time: old working stays put away until you have tried again. */
export function startAttempt(q: Question) {
  const s = openSpace(q.space);
  const id = newId();
  s.put(
    { id, kind: "attempt", parent: "", data: { started: Date.now(), seconds: 0 } satisfies Attempt },
    { id: newId(), kind: "page", parent: id, data: newPage(1, "grid") },
  );
  return id;
}

export function finishAttempt(lib: Space, qid: string, attempt: string, grade: Grade, exam?: string) {
  const q = lib.get<Question>(qid);
  if (!q) return;
  openSpace(q.data.space).patch(attempt, { grade, done: Date.now() });
  const schedule = review(q.data.schedule, grade, day(), exam);
  lib.patch(qid, { schedule, attempts: q.data.attempts + 1 });
  return schedule;
}

export type Status = "new" | "due" | "later";
export const statusOf = (q: Question, today = day()): Status =>
  !q.schedule ? "new" : q.schedule.due <= today ? "due" : "later";

export function dueQuestions(lib: Space): Rec<Question>[] {
  const today = day();
  return lib.list<Question>("question")
    .filter((q) => statusOf(q.data, today) === "due")
    .sort((a, b) => (a.data.schedule!.due < b.data.schedule!.due ? -1 : 1));
}

/** Copies one attempt's ink so it can be sent to a circle as a single record. */
export function packAttempt(q: Question, attempt: string): Submission["sheets"] {
  const s = openSpace(q.space);
  return sortPages(s.list<PageData>("page", attempt)).map((p) => ({
    page: { order: p.data.order, w: p.data.w, h: p.data.h, paper: p.data.paper, tint: p.data.tint },
    els: s.list<El>("el", p.id).map((e) => e.data).sort((a, b) => a.z - b.z),
  }));
}
export const stamp = nextRev;
