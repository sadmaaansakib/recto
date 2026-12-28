import { MAX_FILE_BYTES } from "../../shared/protocol.ts";
import { db } from "./db.ts";
import { newId } from "./ids.ts";
import { session } from "./session.ts";
import { openSpace } from "./space.ts";

export async function addFile(space: string, blob: Blob): Promise<string> {
  if (blob.size > MAX_FILE_BYTES)
    throw new Error(`That file is ${Math.round(blob.size / 1e6)} MB. The limit is ${MAX_FILE_BYTES / 1e6} MB, so split it or compress it first.`);
  const id = newId();
  await (await db).put("files", { id, space, blob, pending: 1 });
  if (openSpace(space).link === "on") void uploadPending(space);
  return id;
}

const loading = new Map<string, Promise<Blob | null>>();
/** From this device if it is here, otherwise from the server, kept for offline use. */
export function getFile(space: string, id: string): Promise<Blob | null> {
  let p = loading.get(id);
  if (!p) {
    p = (async () => {
      const d = await db;
      const row = await d.get("files", id);
      if (row) return row.blob;
      if (!session.me) return null;
      const r = await fetch(`/api/spaces/${space}/files/${id}`).catch(() => null);
      if (!r?.ok) return null;
      const blob = await r.blob();
      await d.put("files", { id, space, blob, pending: 0 });
      return blob;
    })().finally(() => loading.delete(id));
    loading.set(id, p);
  }
  return p;
}

const uploading = new Set<string>();
export async function uploadPending(space: string) {
  if (uploading.has(space)) return;
  uploading.add(space);
  try {
    const d = await db;
    for (const f of await d.getAllFromIndex("files", "space", space)) {
      if (!f.pending) continue;
      const r = await fetch(`/api/spaces/${space}/files/${f.id}`, {
        method: "PUT", headers: { "content-type": f.blob.type }, body: f.blob,
      });
      if (r.ok) await d.put("files", { ...f, pending: 0 });
    }
  } catch {
    // Offline again. The next connection retries.
  } finally {
    uploading.delete(space);
  }
}
