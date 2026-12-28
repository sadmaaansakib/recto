import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { ClientMsg, Peer, Rec, Role, ServerMsg } from "../../shared/protocol.ts";
import { db, toRow } from "./db.ts";
import { nextRev, sawRev } from "./ids.ts";
import { session } from "./session.ts";

export type Draft = Omit<Rec, "rev">;
export type Cursor = { userId: string; name: string; page: string; x: number; y: number; at: number };
type Link = "off" | "connecting" | "on" | "denied";

const tabs = new BroadcastChannel("recto");
const PUSH_BYTES = 800_000;
let wrote: (space: string) => void = () => {};
/** Called with the space whenever something is written on this device. */
export const onWrite = (fn: (space: string) => void) => { wrote = fn; };

/**
 * A space held in memory, saved to IndexedDB on every change and synced over a
 * WebSocket when signed in. Writes land locally first and never wait on the network.
 */
export class Space {
  recs = new Map<string, Rec>();
  private byKey = new Map<string, Set<string>>();
  private versions = new Map<string, number>();
  private cache = new Map<string, { v: number; list: Rec[] }>();
  private subs = new Set<() => void>();
  private watchers = new Set<(recs: Rec[]) => void>();
  private outbox = new Map<string, number>();
  private inFlight = false;
  private ws?: WebSocket;
  private users = 0;
  private retry = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private seq = 0;
  private heard = 0;
  link: Link = "off";
  role: Role = "owner";
  peers: Peer[] = [];
  cursors = new Map<string, Cursor>();
  refused = 0;
  ready: Promise<void>;
  loaded = false;

  constructor(readonly id: string) {
    this.ready = this.load();
  }

  private async load() {
    const d = await db;
    const [rows, out, seq, role] = await Promise.all([
      d.getAllFromIndex("recs", "space", this.id),
      d.getAllFromIndex("outbox", "space", this.id),
      d.get("meta", "seq:" + this.id),
      d.get("meta", "role:" + this.id),
    ]);
    for (const { space: _s, sk: _k, text: _t, ...r } of rows) if (!this.recs.has(r.id)) this.index(r);
    for (const o of out) if (!this.outbox.has(o.id)) this.outbox.set(o.id, o.rev);
    this.seq = seq ?? 0;
    this.role = role ?? "owner";
    this.loaded = true;
    this.emit();
  }

  private index(r: Rec) {
    const old = this.recs.get(r.id);
    if (old) this.byKey.get(old.kind + "|" + old.parent)?.delete(r.id);
    this.recs.set(r.id, r);
    sawRev(r.rev);
    const key = r.kind + "|" + r.parent;
    if (!r.del) {
      if (!this.byKey.has(key)) this.byKey.set(key, new Set());
      this.byKey.get(key)!.add(r.id);
    }
    for (const k of new Set([key, r.kind, old ? old.kind + "|" + old.parent : key]))
      this.versions.set(k, (this.versions.get(k) ?? 0) + 1);
  }

  /** Live records of a kind, optionally under one parent. The array is stable until something in it changes. */
  list<D = any>(kind: string, parent?: string): Rec<D>[] {
    const key = parent === undefined ? kind : kind + "|" + parent;
    const v = this.versions.get(key) ?? 0;
    const hit = this.cache.get(key);
    if (hit?.v === v) return hit.list;
    let list: Rec[];
    if (parent !== undefined) list = [...(this.byKey.get(key) ?? [])].map((id) => this.recs.get(id)!);
    else {
      list = [];
      for (const [k, ids] of this.byKey) if (k.startsWith(kind + "|")) for (const id of ids) list.push(this.recs.get(id)!);
    }
    this.cache.set(key, { v, list });
    return list;
  }

  get<D = any>(id: string): Rec<D> | undefined {
    const r = this.recs.get(id);
    return r && !r.del ? r : undefined;
  }

  subscribe = (fn: () => void) => {
    this.subs.add(fn);
    return () => void this.subs.delete(fn);
  };
  /** Called with every changed record, for the canvas, which skips React. */
  watch(fn: (recs: Rec[]) => void) {
    this.watchers.add(fn);
    return () => void this.watchers.delete(fn);
  }
  private emit(changed: Rec[] = []) {
    for (const w of this.watchers) w(changed);
    for (const s of this.subs) s();
  }

  put(...drafts: Draft[]): Rec[] {
    const recs = drafts.map((d) => ({ ...d, rev: nextRev() }) as Rec);
    for (const r of recs) {
      this.index(r);
      this.outbox.set(r.id, r.rev);
    }
    this.emit(recs);
    void this.save(recs, true);
    tabs.postMessage({ space: this.id, recs });
    this.flush();
    wrote(this.id);
    return recs;
  }
  patch(id: string, data: Record<string, unknown>) {
    const r = this.get(id);
    if (r) this.put({ id: r.id, kind: r.kind, parent: r.parent, data: { ...r.data, ...data } });
  }
  remove(...ids: string[]) {
    const recs = ids.map((id) => this.recs.get(id)).filter((r): r is Rec => !!r && !r.del);
    if (recs.length) this.put(...recs.map((r) => ({ id: r.id, kind: r.kind, parent: r.parent, del: 1 as const, data: {} })));
  }

  private async save(recs: Rec[], queue: boolean, seq?: number) {
    const tx = (await db).transaction(["recs", "outbox", "meta"], "readwrite");
    for (const r of recs) {
      void tx.objectStore("recs").put(toRow(this.id, r));
      if (queue) void tx.objectStore("outbox").put({ space: this.id, id: r.id, rev: r.rev });
    }
    if (seq !== undefined) void tx.objectStore("meta").put(seq, "seq:" + this.id);
    await tx.done;
  }

  /** `force` accepts an equal rev: that is how a sealed solution is replaced by the open one. */
  private apply(incoming: Rec[], seq?: number, force = true) {
    const fresh = incoming.filter((r) => {
      const mine = this.recs.get(r.id);
      return !mine || r.rev > mine.rev || (force && r.rev === mine.rev && !(r.data?.sealed && !mine.data?.sealed));
    });
    for (const r of fresh) this.index(r);
    if (seq !== undefined) this.seq = seq;
    if (fresh.length) this.emit(fresh);
    void this.save(fresh, false, seq);
  }
  fromTab(recs: Rec[]) {
    const fresh = recs.filter((r) => r.rev > (this.recs.get(r.id)?.rev ?? 0));
    for (const r of fresh) this.index(r);
    if (fresh.length) this.emit(fresh);
  }

  // Connection

  acquire() {
    this.users++;
    void this.ready.then(() => this.connect());
    return () => {
      this.users--;
      setTimeout(() => {
        if (this.users || this.outbox.size) return;
        this.disconnect();
      }, 4000);
    };
  }
  disconnect() {
    clearTimeout(this.timer);
    const ws = this.ws;
    this.ws = undefined;
    ws?.close();
    this.setLink("off");
  }
  private setLink(link: Link) {
    if (link === this.link) return;
    this.link = link;
    if (link !== "on") {
      this.heard = 0;
      this.peers = [];
      this.cursors.clear();
      this.inFlight = false;
    }
    this.emit();
  }

  connect() {
    if (this.ws || !session.me || this.id === "u_local" || !navigator.onLine) return;
    this.setLink("connecting");
    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/spaces/${this.id}/ws`);
    this.ws = ws;
    let ping: ReturnType<typeof setInterval>;
    let opened = false;
    ws.onopen = () => {
      opened = true;
      this.retry = 0;
      ping = setInterval(() => ws.send("ping"), 30_000);
      this.send({ t: "hello", since: this.seq });
    };
    ws.onmessage = (e) => {
      if (e.data !== "pong") this.receive(JSON.parse(e.data));
    };
    ws.onclose = (e) => {
      clearInterval(ping);
      if (this.ws !== ws) return;
      this.ws = undefined;
      // The browser hides why an upgrade failed, so ask over HTTP after a few tries.
      if (!opened && this.retry >= 2) {
        void fetch(`/api/spaces/${this.id}/ws`).then((r) => {
          if (r.status === 404) this.setLink("denied");
        }).catch(() => {});
      }
      this.setLink(this.link === "denied" ? "denied" : "off");
      if (!this.users && !this.outbox.size) return;
      clearTimeout(this.timer);
      const wait = e.code === 4000 ? 200 : Math.min(30_000, 500 * 2 ** this.retry++) * (0.7 + Math.random() * 0.6);
      this.timer = setTimeout(() => this.connect(), wait);
    };
  }

  private send(m: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  private receive(m: ServerMsg) {
    if (m.t === "ready") {
      this.role = m.role;
      this.setLink("on");
      this.emit();
      void db.then((d) => d.put("meta", m.role, "role:" + this.id));
      void import("./files.ts").then((f) => f.uploadPending(this.id));
      this.flush();
    } else if (m.t === "delta") {
      this.heard = Date.now();
      this.apply(m.recs, m.seq);
    } else if (m.t === "ack") {
      this.inFlight = false;
      const done: string[] = [];
      for (const [id, rev] of m.revs)
        if ((this.outbox.get(id) ?? Infinity) <= rev) done.push(id);
      done.push(...m.refused);
      for (const id of done) this.outbox.delete(id);
      void db.then((d) => {
        const tx = d.transaction("outbox", "readwrite");
        for (const id of done) void tx.store.delete([this.id, id]);
        return tx.done;
      });
      if (m.refused.length) {
        this.refused += m.refused.length;
        this.emit();
      }
      this.apply(m.rejected, m.seq);
      this.flush();
      this.emit();
    } else if (m.t === "peers") {
      this.peers = m.peers.filter((p) => p.userId !== session.me?.user.id);
      for (const id of this.cursors.keys()) if (!this.peers.some((p) => p.userId === id)) this.cursors.delete(id);
      this.emit();
    } else if (m.t === "cursor") {
      this.cursors.set(m.userId, { ...m, at: Date.now() });
      this.emit();
    }
  }

  cursor(page: string, x: number, y: number) {
    if (this.peers.length) this.send({ t: "cursor", page, x: Math.round(x), y: Math.round(y) });
  }

  flush() {
    if (this.link !== "on" || this.inFlight || !this.outbox.size) return;
    const recs: Rec[] = [];
    let size = 0;
    for (const id of this.outbox.keys()) {
      const r = this.recs.get(id);
      if (!r) continue;
      recs.push(r);
      size += JSON.stringify(r).length;
      if (size > PUSH_BYTES) break;
    }
    if (!recs.length) return;
    this.inFlight = true;
    this.send({ t: "push", recs });
  }

  /** Waits until this device has everything the server has. The reply to "hello" always comes, even when empty. */
  async upToDate(ms = 15_000) {
    for (const end = Date.now() + ms; Date.now() < end; await new Promise((ok) => setTimeout(ok, 150)))
      if (this.link === "on" && this.heard && Date.now() - this.heard > 600) return true;
    return false;
  }

  get pending() {
    return this.outbox.size;
  }
}

const spaces = new Map<string, Space>();
export const openSpace = (id: string) => {
  let s = spaces.get(id);
  if (!s) spaces.set(id, (s = new Space(id)));
  return s;
};
export const allSpaces = () => [...spaces.values()];
export const forgetSpaces = () => {
  for (const s of spaces.values()) s.disconnect();
  spaces.clear();
};

tabs.onmessage = (e) => spaces.get(e.data.space)?.fromTab(e.data.recs);
addEventListener("online", () => spaces.forEach((s) => s.connect()));
addEventListener("offline", () => spaces.forEach((s) => s.disconnect()));

/** Sends anything written offline, including to notebooks that are not open now. */
export async function flushEverything() {
  const d = await db;
  const ids = new Set((await d.getAll("outbox")).map((o) => o.space));
  for (const f of await d.getAll("files")) if (f.pending) ids.add(f.space);
  for (const id of ids) if (id !== "u_local") openSpace(id).acquire()();
}

/** Opens a space for as long as the component is mounted. */
export function useSpace(id: string): Space {
  const s = useMemo(() => openSpace(id), [id]);
  useEffect(() => s.acquire(), [s]);
  return s;
}
export function useRecs<D = any>(s: Space, kind: string, parent?: string): Rec<D>[] {
  return useSyncExternalStore(s.subscribe, () => s.list<D>(kind, parent));
}
export function useRec<D = any>(s: Space, id: string): Rec<D> | undefined {
  return useSyncExternalStore(s.subscribe, () => s.get<D>(id));
}
/** Subscribes to loading, connection and presence, returned as primitives so renders stay cheap. */
export function useStatus(s: Space) {
  useSyncExternalStore(s.subscribe, () => `${s.loaded}|${s.link}|${s.role}|${s.pending > 0}|${s.refused}|${s.peers.map((p) => p.userId)}`);
  return { loaded: s.loaded, link: s.link, role: s.role, pending: s.pending, peers: s.peers };
}
