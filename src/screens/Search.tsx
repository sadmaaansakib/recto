import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { db, type Row } from "../lib/db.ts";
import type { Course, Notebook, Question } from "../lib/model.ts";
import { libraryId } from "../lib/session.ts";
import { openSpace } from "../lib/space.ts";
import { Dialog } from "../ui/ui.tsx";

type Hit = { key: string; href: string; title: string; note: string };

/** Looks through titles, typed text and the text inside imported PDFs. */
export function SearchDialog({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [, go] = useLocation();
  useEffect(() => void db.then((d) => d.getAllFromIndex("recs", "sk", 1)).then(setRows), []);
  const hits = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const ok = (s = "") => { const l = s.toLowerCase(); return words.every((w) => l.includes(w)); };
    const lib = openSpace(libraryId());
    const books = new Map(lib.list<Notebook>("notebook").map((n) => [n.id, n.data]));
    const out: Hit[] = [];
    for (const c of lib.list<Course>("course")) if (ok(c.data.name + " " + c.data.code)) out.push({ key: c.id, href: "/course/" + c.id, title: c.data.name, note: "Course" });
    for (const [id, n] of books) if (ok(n.title)) out.push({ key: id, href: "/notebook/" + id, title: n.title, note: "Notebook" });
    for (const p of lib.list<Question>("question")) if (ok(p.data.title + " " + (p.data.text ?? ""))) out.push({ key: p.id, href: "/question/" + p.id, title: p.data.title, note: "Problem" });
    for (const r of rows) {
      const book = books.get(r.space);
      if (!book || !ok(r.text)) continue;
      const text = r.text!, at = text.toLowerCase().indexOf(words[0]);
      const page = r.kind === "page" ? r.id : r.parent;
      out.push({
        key: r.space + r.id, href: `/notebook/${r.space}?page=${page}`, title: book.title,
        note: (at > 30 ? "…" : "") + text.slice(Math.max(0, at - 30), at + 70).replace(/\n/g, " "),
      });
      if (out.length > 60) break;
    }
    return out;
  }, [q, rows]);
  return (
    <Dialog title="Search" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (hits[0]) { go(hits[0].href); onClose(); } }}>
        <input type="search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" placeholder="Titles, typed notes and PDF text" />
      </form>
      <ul className="hits">
        {hits.map((h) => <li key={h.key}><button onClick={() => { go(h.href); onClose(); }}><span>{h.title}</span><small>{h.note}</small></button></li>)}
        {q.trim() && !hits.length && <li className="quiet">No matches. Handwriting isn't searchable, but typed text and PDFs are.</li>}
      </ul>
    </Dialog>
  );
}
