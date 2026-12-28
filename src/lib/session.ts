import { useSyncExternalStore } from "react";
import type { Me } from "../../shared/protocol.ts";
import { db, toRow, wipe } from "./db.ts";
import { nextRev } from "./ids.ts";

const subs = new Set<() => void>();
export const session = {
  me: null as Me | null,
  booted: false,
  set(me: Me | null) {
    this.me = me;
    this.booted = true;
    subs.forEach((f) => f());
  },
};
export const useMe = () =>
  useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => session.me);
export const useBooted = () =>
  useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => session.booted);

/** Your library: on this device only until you sign in, then under your account. */
export const libraryId = () => (session.me ? "u_" + session.me.user.id : "u_local");

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly body: any) {
    super(message);
  }
}
export async function api<T = any>(path: string, body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch("/api" + path, body === undefined ? undefined : {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError("You're offline. Connect to the internet and try again.", 0, null);
  }
  const data: any = await r.json().catch(() => null);
  if (!r.ok || !data) throw new ApiError(data?.error ?? "The server didn't answer. Try again.", r.status, data);
  return data;
}

/** Starts from the saved session so the app opens offline, then refreshes it in the background. */
export async function boot() {
  const d = await db;
  session.set((await d.get("meta", "me")) ?? null);
  await refreshMe();
}
export async function refreshMe() {
  try {
    const me = await api<Me>("/me");
    await (await db).put("meta", me, "me");
    session.set(me);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401 && session.me) {
      // Session ended. Keep the notes on the device; signing in again resumes sync.
      session.set({ ...session.me });
      expired.set(true);
    }
  }
}
export const expired = {
  value: false,
  set(v: boolean) {
    this.value = v;
    subs.forEach((f) => f());
  },
};
export const useExpired = () =>
  useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => expired.value);

/** The password never leaves the device: the server only sees this stretched key. */
async function stretch(handle: string, password: string) {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey("raw", enc.encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", iterations: 600_000, salt: enc.encode("recto:" + handle) }, base, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function signIn(mode: "signup" | "signin", f: { handle: string; name: string; password: string; code: string }) {
  const handle = f.handle.trim().toLowerCase();
  await api("/" + mode, { handle, name: f.name, code: f.code, key: await stretch(handle, f.password) });
  const me = await api<Me>("/me");
  const d = await db;
  const previous: Me | undefined = await d.get("meta", "me");
  if (previous && previous.user.id !== me.user.id) await wipe();
  await adoptLocalLibrary("u_" + me.user.id);
  await d.put("meta", me, "me");
  location.assign("/");
}

/** Moves notes made before signing in into the account. Ids are random, so nothing collides. */
async function adoptLocalLibrary(to: string) {
  const d = await db;
  const tx = d.transaction(["recs", "outbox"], "readwrite");
  const recs = tx.objectStore("recs");
  const out = tx.objectStore("outbox");
  for (const row of await recs.index("space").getAll("u_local")) {
    void recs.delete(["u_local", row.id]);
    void out.delete(["u_local", row.id]);
    if (row.del) continue;
    const { space: _s, sk: _k, text: _t, ...r } = row;
    const moved = { ...r, rev: nextRev() };
    void recs.put(toRow(to, moved));
    void out.put({ space: to, id: r.id, rev: moved.rev });
  }
  await tx.done;
}

/** How many changes exist only on this device. */
export async function unsynced() {
  const d = await db;
  return (await d.count("outbox")) + (await d.getAll("files")).filter((f) => f.pending).length;
}
export async function signOut() {
  await api("/signout", {}).catch(() => {});
  localStorage.removeItem("recto-drive-queue");
  localStorage.removeItem("recto-drive-last");
  await wipe();
  location.assign("/");
}
