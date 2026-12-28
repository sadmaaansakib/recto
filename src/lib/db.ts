import { openDB, type DBSchema } from "idb";
import type { Rec } from "../../shared/protocol.ts";

/** `sk` is only set on rows with searchable text, so its index stays tiny. */
export type Row = Rec & { space: string; sk?: 1; text?: string };
export type FileRow = { id: string; space: string; blob: Blob; pending: 0 | 1 };

interface Schema extends DBSchema {
  recs: { key: [string, string]; value: Row; indexes: { space: string; sk: number } };
  outbox: { key: [string, string]; value: { space: string; id: string; rev: number }; indexes: { space: string } };
  files: { key: string; value: FileRow; indexes: { space: string } };
  meta: { key: string; value: any };
}

export const db = openDB<Schema>("recto", 1, {
  upgrade(d) {
    const recs = d.createObjectStore("recs", { keyPath: ["space", "id"] });
    recs.createIndex("space", "space");
    recs.createIndex("sk", "sk");
    d.createObjectStore("outbox", { keyPath: ["space", "id"] }).createIndex("space", "space");
    d.createObjectStore("files", { keyPath: "id" }).createIndex("space", "space");
    d.createObjectStore("meta");
  },
});

export const toRow = (space: string, r: Rec): Row => {
  const text: string | undefined = r.del ? undefined : r.kind === "page" || r.data?.t === "text" ? r.data?.text : undefined;
  return { ...r, space, ...(text ? { sk: 1 as const, text } : {}) };
};

export async function wipe() {
  const d = await db;
  const tx = d.transaction(["recs", "outbox", "files", "meta"], "readwrite");
  await Promise.all([
    tx.objectStore("recs").clear(), tx.objectStore("outbox").clear(),
    tx.objectStore("files").clear(), tx.objectStore("meta").clear(), tx.done,
  ]);
}
