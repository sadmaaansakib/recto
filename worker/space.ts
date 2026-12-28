import { DurableObject } from "cloudflare:workers";
import {
  clampRev, MAX_RECORD_BYTES, mayWriteToCircle, sealFor, submissionId, wins,
  type ClientMsg, type Peer, type Rec, type Role, type ServerMsg,
} from "../shared/protocol.ts";
import type { Env } from "./env.ts";

type Who = { userId: string; name: string; role: Role; circle: boolean };
type Row = { id: string; seq: number; json: string };

const PAGE_BYTES = 1_000_000;
const CHUNK = 1_500_000;

/** One syncing space: stores records, merges writes and relays them to everyone connected. */
export class Space extends DurableObject<Env> {
  private sql = this.ctx.storage.sql;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS recs (id TEXT PRIMARY KEY, seq INTEGER, kind TEXT, parent TEXT, rev INTEGER, json TEXT);
      CREATE INDEX IF NOT EXISTS recs_seq ON recs (seq);
      CREATE INDEX IF NOT EXISTS recs_parent ON recs (parent, kind);
      CREATE TABLE IF NOT EXISTS files (id TEXT, part INTEGER, type TEXT, bytes BLOB, PRIMARY KEY (id, part));
    `);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  /** Only reached through the Worker, which has already checked the session and role. */
  async fetch(req: Request): Promise<Response> {
    const who = JSON.parse(decodeURIComponent(req.headers.get("x-recto-who")!)) as Who;
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [who.userId]);
    server.serializeAttachment(who);
    this.send(server, { t: "ready", role: who.role });
    this.sendPeers();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const who = ws.deserializeAttachment() as Who;
    let msg: ClientMsg;
    try {
      msg = JSON.parse(raw as string);
    } catch {
      return ws.close(1003, "bad message");
    }
    if (msg.t === "hello") this.catchUp(ws, who, Number(msg.since) || 0);
    else if (msg.t === "push" && Array.isArray(msg.recs)) this.push(ws, who, msg.recs);
    else if (msg.t === "cursor")
      this.relay(ws, { t: "cursor", userId: who.userId, name: who.name, page: String(msg.page), x: +msg.x, y: +msg.y });
  }

  async webSocketClose(ws: WebSocket) {
    this.sendPeers(ws);
  }

  private send(ws: WebSocket, msg: ServerMsg) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // The socket is closing; the client catches up from its cursor when it returns.
    }
  }

  private relay(from: WebSocket, msg: ServerMsg) {
    for (const ws of this.ctx.getWebSockets()) if (ws !== from) this.send(ws, msg);
  }

  private sendPeers(leaving?: WebSocket) {
    const seen = new Map<string, Peer>();
    const live = this.ctx.getWebSockets().filter((w) => w !== leaving);
    for (const ws of live) {
      const { userId, name } = ws.deserializeAttachment() as Who;
      seen.set(userId, { userId, name });
    }
    for (const ws of live) this.send(ws, { t: "peers", peers: [...seen.values()] });
  }

  private seq(): number {
    return this.sql.exec<{ s: number | null }>("SELECT MAX(seq) AS s FROM recs").one().s ?? 0;
  }

  private get(id: string): Rec | undefined {
    const r = this.sql.exec<{ json: string }>("SELECT json FROM recs WHERE id = ?", id).toArray()[0];
    return r && JSON.parse(r.json);
  }

  private handedIn = (userId: string) => (challengeId: string) =>
    this.sql.exec("SELECT 1 FROM recs WHERE id = ?", submissionId(challengeId, userId)).toArray().length > 0;

  private catchUp(ws: WebSocket, who: Who, since: number) {
    // What you may see in a circle changes when you hand in, so those always resend in full.
    if (who.circle) since = 0;
    const has = this.handedIn(who.userId);
    let batch: Rec[] = [];
    let size = 0;
    let last = since;
    for (const row of this.sql.exec<Row>("SELECT id, seq, json FROM recs WHERE seq > ? ORDER BY seq", since)) {
      const rec = JSON.parse(row.json) as Rec;
      batch.push(who.circle ? sealFor(rec, who.userId, has) : rec);
      size += row.json.length;
      last = row.seq;
      if (size > PAGE_BYTES) {
        this.send(ws, { t: "delta", recs: batch, seq: last });
        batch = [];
        size = 0;
      }
    }
    this.send(ws, { t: "delta", recs: batch, seq: last });
  }

  private push(ws: WebSocket, who: Who, recs: Rec[]) {
    const accepted: Rec[] = [];
    const rejected: Rec[] = [];
    const refused: string[] = [];
    const revs: [string, number][] = [];
    const unlocked: string[] = [];
    let seq = this.seq();
    const has = this.handedIn(who.userId);

    for (const r of recs) {
      if (typeof r?.id !== "string" || typeof r.kind !== "string" || typeof r.rev !== "number") continue;
      const existing = this.get(r.id);
      const rec: Rec = {
        id: r.id, kind: r.kind, parent: String(r.parent ?? ""), rev: clampRev(r.rev, Date.now()),
        ...(r.del ? { del: 1 as const } : {}), data: r.del ? {} : r.data,
      };
      if (existing && !wins(rec.rev, existing.rev)) {
        revs.push([r.id, r.rev]);
        if (existing.rev > rec.rev) rejected.push(who.circle ? sealFor(existing, who.userId, has) : existing);
        continue;
      }
      const json = JSON.stringify(rec);
      const allowed =
        who.role !== "view" &&
        json.length <= MAX_RECORD_BYTES &&
        (!who.circle ||
          mayWriteToCircle(rec, existing?.del ? undefined : existing, { id: who.userId, isOwner: who.role === "owner" }, has));
      if (!allowed) {
        refused.push(r.id);
        continue;
      }
      this.sql.exec("INSERT OR REPLACE INTO recs VALUES (?, ?, ?, ?, ?, ?)",
        rec.id, ++seq, rec.kind, rec.parent, rec.rev, json);
      accepted.push(rec);
      revs.push([r.id, r.rev]);
      if (rec.kind === "sub") unlocked.push(rec.parent);
    }

    this.send(ws, { t: "ack", revs, rejected, refused, seq });
    if (accepted.length) {
      for (const other of this.ctx.getWebSockets()) {
        if (other === ws) continue;
        const o = other.deserializeAttachment() as Who;
        const seen = who.circle ? accepted.map((r) => sealFor(r, o.userId, this.handedIn(o.userId))) : accepted;
        this.send(other, { t: "delta", recs: seen, seq });
      }
    }
    for (const challenge of who.circle ? unlocked : []) {
      const open = this.sql.exec<{ json: string }>(
        "SELECT json FROM recs WHERE parent = ? AND kind IN ('sub', 'comment')", challenge)
        .toArray().map((r) => JSON.parse(r.json) as Rec);
      for (const mine of this.ctx.getWebSockets(who.userId)) this.send(mine, { t: "delta", recs: open, seq });
    }
  }

  /** Drops every connection so clients reconnect and have their access checked again. */
  async recheckAccess() {
    for (const ws of this.ctx.getWebSockets()) ws.close(4000, "access changed");
  }

  async putFile(id: string, type: string, bytes: ArrayBuffer) {
    this.sql.exec("DELETE FROM files WHERE id = ?", id);
    for (let part = 0, at = 0; at < bytes.byteLength; part++, at += CHUNK)
      this.sql.exec("INSERT INTO files VALUES (?, ?, ?, ?)", id, part, type, bytes.slice(at, at + CHUNK));
  }

  async getFile(id: string): Promise<{ type: string; body: ReadableStream<Uint8Array> } | null> {
    const parts = this.sql.exec<{ n: number; type: string | null }>(
      "SELECT COUNT(*) AS n, MAX(type) AS type FROM files WHERE id = ?", id).one();
    if (!parts.n) return null;
    let part = 0;
    const sql = this.sql;
    const body = new ReadableStream<Uint8Array>({
      type: "bytes",
      pull(ctl: ReadableByteStreamController) {
        if (part >= parts.n) return ctl.close();
        const { bytes } = sql.exec<{ bytes: ArrayBuffer }>(
          "SELECT bytes FROM files WHERE id = ? AND part = ?", id, part++).one();
        ctl.enqueue(new Uint8Array(bytes));
      },
    } as any);
    return { type: parts.type ?? "application/octet-stream", body };
  }
}
