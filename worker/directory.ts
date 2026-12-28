import { DurableObject } from "cloudflare:workers";
import type { Circle, Me, Role, Share } from "../shared/protocol.ts";
import type { Env } from "./env.ts";
import { freshToken, revoke, type GoogleApp } from "./google.ts";

type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

const SESSION_MS = 180 * 86_400_000;
const LOCK_MS = 15 * 60_000;
const MAX_FAILS = 8;

const hex = (b: ArrayBuffer | Uint8Array) =>
  [...new Uint8Array(b as ArrayBuffer)].map((x) => x.toString(16).padStart(2, "0")).join("");
const random = (bytes: number) => hex(crypto.getRandomValues(new Uint8Array(bytes)));
const sha256 = async (s: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
// No 0/O or 1/I, because people read these out loud.
const inviteCode = () => {
  const abc = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  return [...crypto.getRandomValues(new Uint8Array(10))].map((b) => abc[b % 32]).join("");
};

/**
 * Accounts, circles and who may open which space. One instance serves the whole
 * app: it is only consulted on sign-in and when a space is opened, never per
 * stroke, so a group of friends will not come near its limits.
 */
export class Directory extends DurableObject<Env> {
  private sql = this.ctx.storage.sql;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, handle TEXT UNIQUE, name TEXT, salt TEXT, hash TEXT);
      CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id TEXT, expires INTEGER);
      CREATE TABLE IF NOT EXISTS fails (handle TEXT PRIMARY KEY, n INTEGER, since INTEGER);
      CREATE TABLE IF NOT EXISTS circles (id TEXT PRIMARY KEY, name TEXT, invite TEXT UNIQUE, owner_id TEXT);
      CREATE TABLE IF NOT EXISTS members (circle_id TEXT, user_id TEXT, PRIMARY KEY (circle_id, user_id));
      CREATE TABLE IF NOT EXISTS notebooks (id TEXT PRIMARY KEY, owner_id TEXT);
      CREATE TABLE IF NOT EXISTS shares (notebook_id TEXT, circle_id TEXT, title TEXT, role TEXT,
        PRIMARY KEY (notebook_id, circle_id));
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE IF NOT EXISTS drive (user_id TEXT PRIMARY KEY, refresh TEXT, token TEXT, expires INTEGER);
    `);
  }

  private row<T extends Record<string, SqlStorageValue>>(q: string, ...args: unknown[]): T | undefined {
    return this.sql.exec<T>(q, ...args).toArray()[0];
  }

  private async openSession(userId: string) {
    const token = random(32);
    const hash = await sha256(token);
    this.sql.exec("DELETE FROM sessions WHERE expires < ?", Date.now());
    this.sql.exec("INSERT INTO sessions VALUES (?, ?, ?)", hash, userId, Date.now() + SESSION_MS);
    return token;
  }

  /** `key` is already stretched in the browser (PBKDF2), so one salted hash is enough here. */
  async signUp(handle: string, name: string, key: string): Promise<Result<{ token: string }>> {
    const salt = random(16);
    const hash = await sha256(salt + key);
    if (this.row("SELECT id FROM users WHERE handle = ?", handle))
      return { ok: false, error: "That username is taken. Try another." };
    const id = random(12);
    this.sql.exec("INSERT INTO users VALUES (?, ?, ?, ?, ?)", id, handle, name, salt, hash);
    return { ok: true, token: await this.openSession(id) };
  }

  async signIn(handle: string, key: string): Promise<Result<{ token: string }>> {
    const now = Date.now();
    const f = this.row<{ n: number; since: number }>("SELECT n, since FROM fails WHERE handle = ?", handle);
    const active = f && now - f.since < LOCK_MS ? f : undefined;
    if (active && active.n >= MAX_FAILS)
      return { ok: false, error: "Too many attempts. Wait 15 minutes, then try again." };
    // Count the attempt before hashing so parallel guesses cannot slip past the limit.
    this.sql.exec("INSERT OR REPLACE INTO fails VALUES (?, ?, ?)", handle, (active?.n ?? 0) + 1, active?.since ?? now);
    const u = this.row<{ id: string; salt: string; hash: string }>(
      "SELECT id, salt, hash FROM users WHERE handle = ?", handle);
    const given = await sha256((u?.salt ?? "") + key);
    if (!u || given !== u.hash) return { ok: false, error: "Username or password is wrong." };
    this.sql.exec("DELETE FROM fails WHERE handle = ?", handle);
    return { ok: true, token: await this.openSession(u.id) };
  }

  async signOut(token: string) {
    this.sql.exec("DELETE FROM sessions WHERE hash = ?", await sha256(token));
  }

  async whoIs(token: string): Promise<{ id: string; name: string } | null> {
    const hash = await sha256(token);
    return this.row<{ id: string; name: string }>(
      `SELECT u.id, u.name FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.hash = ? AND s.expires > ?`, hash, Date.now()) ?? null;
  }

  async me(userId: string): Promise<Me> {
    const user = this.row<{ id: string; name: string }>("SELECT id, name FROM users WHERE id = ?", userId)!;
    const circles: Circle[] = this.sql.exec<{ id: string; name: string; invite: string; owner_id: string }>(
      `SELECT c.* FROM circles c JOIN members m ON m.circle_id = c.id WHERE m.user_id = ? ORDER BY c.name`, userId)
      .toArray()
      .map((c) => ({
        id: c.id, name: c.name, invite: c.invite, ownerId: c.owner_id,
        members: this.sql.exec<{ userId: string; name: string }>(
          `SELECT u.id AS userId, u.name FROM members m JOIN users u ON u.id = m.user_id
           WHERE m.circle_id = ? ORDER BY u.name`, c.id).toArray(),
      }));
    const shares = this.sql.exec(
      `SELECT s.notebook_id AS notebookId, s.circle_id AS circleId, s.title, s.role,
              n.owner_id AS ownerId, u.name AS ownerName
       FROM shares s JOIN members m ON m.circle_id = s.circle_id AND m.user_id = ?
       JOIN notebooks n ON n.id = s.notebook_id JOIN users u ON u.id = n.owner_id`, userId)
      .toArray() as unknown as Share[];
    const drive = {
      ready: !!this.google(), admin: this.isAdmin(userId),
      on: !!this.row("SELECT 1 AS x FROM drive WHERE user_id = ?", userId),
    };
    return { user, circles, shares, drive };
  }

  // Google Drive

  /** Whoever made the first account runs this copy of Recto. */
  private isAdmin(userId: string) {
    return this.row<{ id: string }>("SELECT id FROM users ORDER BY rowid LIMIT 1")?.id === userId;
  }
  private google(): GoogleApp | null {
    const r = this.row<{ value: string }>("SELECT value FROM settings WHERE key = 'google'");
    return r ? JSON.parse(r.value) : null;
  }
  async setUpGoogle(userId: string, app: GoogleApp): Promise<boolean> {
    if (!this.isAdmin(userId)) return false;
    // Connections made through another Google project stop working, so start afresh.
    if (this.google()?.id !== app.id) this.sql.exec("DELETE FROM drive");
    this.sql.exec("INSERT OR REPLACE INTO settings VALUES ('google', ?)", JSON.stringify(app));
    return true;
  }
  /** For the server's own use when connecting. The secret is never sent to a browser. */
  async googleApp(): Promise<GoogleApp | null> {
    return this.google();
  }
  async connectDrive(userId: string, refresh: string) {
    this.sql.exec("INSERT OR REPLACE INTO drive VALUES (?, ?, NULL, 0)", userId, refresh);
  }
  async disconnectDrive(userId: string) {
    const d = this.row<{ refresh: string }>("SELECT refresh FROM drive WHERE user_id = ?", userId);
    this.sql.exec("DELETE FROM drive WHERE user_id = ?", userId);
    if (d) await revoke(d.refresh);
  }
  async driveToken(userId: string): Promise<{ token: string; expires: number } | "gone" | "later"> {
    const app = this.google();
    const d = this.row<{ refresh: string; token: string | null; expires: number }>("SELECT * FROM drive WHERE user_id = ?", userId);
    if (!app || !d) return "gone";
    if (d.token && d.expires - Date.now() > 300_000) return { token: d.token, expires: d.expires };
    const t = await freshToken(app, d.refresh);
    if (t === "gone") this.sql.exec("DELETE FROM drive WHERE user_id = ? AND refresh = ?", userId, d.refresh);
    else if (t !== "later") this.sql.exec("UPDATE drive SET token = ?, expires = ? WHERE user_id = ? AND refresh = ?", t.token, t.expires, userId, d.refresh);
    return t;
  }

  /** Returns the caller's role in a space, or null. The first person to open a new notebook owns it. */
  async access(userId: string, spaceId: string): Promise<Role | null> {
    const id = spaceId.slice(2);
    if (spaceId.startsWith("u_")) return id === userId ? "owner" : null;
    if (spaceId.startsWith("g_")) {
      const c = this.row<{ owner_id: string }>(
        `SELECT c.owner_id FROM circles c JOIN members m ON m.circle_id = c.id
         WHERE c.id = ? AND m.user_id = ?`, spaceId, userId);
      return c ? (c.owner_id === userId ? "owner" : "edit") : null;
    }
    if (!spaceId.startsWith("n_")) return null;
    const n = this.row<{ owner_id: string }>("SELECT owner_id FROM notebooks WHERE id = ?", spaceId);
    if (!n) {
      this.sql.exec("INSERT INTO notebooks VALUES (?, ?)", spaceId, userId);
      return "owner";
    }
    if (n.owner_id === userId) return "owner";
    const roles = this.sql.exec<{ role: string }>(
      `SELECT s.role FROM shares s JOIN members m ON m.circle_id = s.circle_id
       WHERE s.notebook_id = ? AND m.user_id = ?`, spaceId, userId).toArray().map((r) => r.role);
    return roles.includes("edit") ? "edit" : roles.includes("view") ? "view" : null;
  }

  async createCircle(userId: string, name: string): Promise<string> {
    const id = "g_" + random(16);
    this.sql.exec("INSERT INTO circles VALUES (?, ?, ?, ?)", id, name, inviteCode(), userId);
    this.sql.exec("INSERT INTO members VALUES (?, ?)", id, userId);
    return id;
  }

  async joinCircle(userId: string, invite: string): Promise<Result<{ id: string }>> {
    const c = this.row<{ id: string }>("SELECT id FROM circles WHERE invite = ?", invite);
    if (!c) return { ok: false, error: "No circle has that code. Check it with the friend who sent it." };
    this.sql.exec("INSERT OR IGNORE INTO members VALUES (?, ?)", c.id, userId);
    return { ok: true, id: c.id };
  }

  /** Leaving takes your shared notebooks with you. Returns the spaces whose access changed. */
  async leaveCircle(userId: string, circleId: string): Promise<string[]> {
    const affected = this.sql.exec<{ id: string }>(
      "SELECT notebook_id AS id FROM shares WHERE circle_id = ?", circleId).toArray().map((r) => r.id);
    this.sql.exec(
      `DELETE FROM shares WHERE circle_id = ? AND notebook_id IN (SELECT id FROM notebooks WHERE owner_id = ?)`,
      circleId, userId);
    this.sql.exec("DELETE FROM members WHERE circle_id = ? AND user_id = ?", circleId, userId);
    const next = this.row<{ user_id: string }>("SELECT user_id FROM members WHERE circle_id = ? LIMIT 1", circleId);
    if (next)
      this.sql.exec("UPDATE circles SET owner_id = ? WHERE id = ? AND owner_id = ?", next.user_id, circleId, userId);
    else {
      this.sql.exec("DELETE FROM circles WHERE id = ?", circleId);
      this.sql.exec("DELETE FROM shares WHERE circle_id = ?", circleId);
    }
    return [circleId, ...affected];
  }

  async setShare(
    userId: string, notebookId: string, circleId: string, role: "edit" | "view" | null, title: string,
  ): Promise<boolean> {
    if ((await this.access(userId, notebookId)) !== "owner") return false;
    if (!(await this.access(userId, circleId))) return false;
    if (role) this.sql.exec("INSERT OR REPLACE INTO shares VALUES (?, ?, ?, ?)", notebookId, circleId, title, role);
    else this.sql.exec("DELETE FROM shares WHERE notebook_id = ? AND circle_id = ?", notebookId, circleId);
    return true;
  }
}
