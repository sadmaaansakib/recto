import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { MAX_FILE_BYTES } from "../shared/protocol.ts";
import type { Env } from "./env.ts";
import { consentUrl, redeem } from "./google.ts";

export { Directory } from "./directory.ts";
export { Space } from "./space.ts";

type App = { Bindings: Env; Variables: { user: { id: string; name: string } } };
const app = new Hono<App>().basePath("/api");

const directory = (c: Context<App>) => c.env.DIRECTORY.getByName("main");
const SPACE_ID = /^[ung]_[a-z0-9]{8,64}$/;
const FILE_ID = /^[a-z0-9]{8,64}$/;
const FILE_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp"];

const startSession = (c: Context<App>, token: string) =>
  setCookie(c, "recto_session", token, {
    httpOnly: true, sameSite: "Lax", path: "/", maxAge: 180 * 86_400,
    secure: new URL(c.req.url).protocol === "https:",
  });

// Browsers always send Origin on writes and WebSocket upgrades; refuse other sites.
app.use(async (c, next) => {
  const origin = c.req.header("origin");
  if (origin && new URL(origin).host !== new URL(c.req.url).host) return c.json({ error: "Wrong origin" }, 403);
  await next();
});

app.post("/signup", async (c) => {
  const b = await c.req.json<Record<string, string>>();
  const handle = String(b.handle ?? "").trim().toLowerCase();
  const name = String(b.name ?? "").trim().slice(0, 40) || handle;
  if (!/^[a-z0-9_.-]{3,24}$/.test(handle))
    return c.json({ error: "Usernames are 3 to 24 letters, numbers, dots, dashes or underscores." }, 400);
  if (!/^[0-9a-f]{64}$/.test(b.key ?? "")) return c.json({ error: "Bad request" }, 400);
  if (c.env.SIGNUP_CODE && b.code !== c.env.SIGNUP_CODE)
    return c.json({ error: "This copy of Recto needs a sign-up code. Ask whoever runs it.", needsCode: true }, 403);
  const r = await directory(c).signUp(handle, name, b.key);
  if (!r.ok) return c.json({ error: r.error }, 409);
  startSession(c, r.token);
  return c.json({ ok: true });
});

app.post("/signin", async (c) => {
  const b = await c.req.json<Record<string, string>>();
  const r = await directory(c).signIn(String(b.handle ?? "").trim().toLowerCase(), String(b.key ?? ""));
  if (!r.ok) return c.json({ error: r.error }, 401);
  startSession(c, r.token);
  return c.json({ ok: true });
});

app.use(async (c, next) => {
  const token = getCookie(c, "recto_session");
  const user = token ? await directory(c).whoIs(token) : null;
  if (!user) return c.json({ error: "Sign in first" }, 401);
  c.set("user", user);
  await next();
});

app.post("/signout", async (c) => {
  await directory(c).signOut(getCookie(c, "recto_session")!);
  deleteCookie(c, "recto_session", { path: "/" });
  return c.json({ ok: true });
});

app.get("/me", async (c) => c.json(await directory(c).me(c.var.user.id)));

const driveReturn = (c: Context<App>) => new URL("/api/drive/callback", c.req.url).href;

app.post("/drive/setup", async (c) => {
  const b = await c.req.json<Record<string, string>>();
  const id = String(b.id ?? "").trim(), secret = String(b.secret ?? "").trim();
  if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(id)) return c.json({ error: "That isn't a client ID. It ends in .apps.googleusercontent.com." }, 400);
  if (!/^[\w-]{10,200}$/.test(secret)) return c.json({ error: "That client secret doesn't look right. Copy it again from Google." }, 400);
  if (!(await directory(c).setUpGoogle(c.var.user.id, { id, secret })))
    return c.json({ error: "Only the person who made the first account can set this up." }, 403);
  return c.json({ ok: true });
});

app.get("/drive/connect", async (c) => {
  const google = await directory(c).googleApp();
  if (!google) return c.redirect("/account?drive=failed");
  // Google hands this back, which proves the reply belongs to this browser.
  const state = crypto.randomUUID();
  setCookie(c, "recto_drive", state, { httpOnly: true, sameSite: "Lax", path: "/api/drive", maxAge: 600, secure: new URL(c.req.url).protocol === "https:" });
  return c.redirect(consentUrl(google, driveReturn(c), state));
});

app.get("/drive/callback", async (c) => {
  const state = getCookie(c, "recto_drive"), code = c.req.query("code");
  deleteCookie(c, "recto_drive", { path: "/api/drive" });
  const google = await directory(c).googleApp();
  if (!google || !state || state !== c.req.query("state") || !code) return c.redirect("/account?drive=failed");
  const refresh = await redeem(google, code, driveReturn(c));
  if (!refresh) return c.redirect("/account?drive=failed");
  await directory(c).connectDrive(c.var.user.id, refresh);
  return c.redirect("/account?drive=on");
});

app.post("/drive/token", async (c) => {
  const t = await directory(c).driveToken(c.var.user.id);
  if (t === "gone") return c.json({ error: "Google Drive needs connecting again. Open your account page.", reconnect: true }, 409);
  if (t === "later") return c.json({ error: "Google didn't answer. It will be tried again." }, 502);
  c.header("cache-control", "no-store");
  return c.json(t);
});

app.post("/drive/disconnect", async (c) => {
  await directory(c).disconnectDrive(c.var.user.id);
  return c.json({ ok: true });
});

app.post("/circles", async (c) => {
  const name = String((await c.req.json<any>()).name ?? "").trim().slice(0, 60);
  if (!name) return c.json({ error: "Give the circle a name." }, 400);
  return c.json({ id: await directory(c).createCircle(c.var.user.id, name) });
});

app.post("/circles/join", async (c) => {
  const code = String((await c.req.json<any>()).code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const r = await directory(c).joinCircle(c.var.user.id, code);
  return r.ok ? c.json({ id: r.id }) : c.json({ error: r.error }, 404);
});

app.post("/circles/:id/leave", async (c) => {
  const circle = c.req.param("id");
  if (!(await directory(c).access(c.var.user.id, circle))) return c.json({ error: "Not found" }, 404);
  const affected = await directory(c).leaveCircle(c.var.user.id, circle);
  await Promise.all(affected.map((id) => c.env.SPACES.getByName(id).recheckAccess()));
  return c.json({ ok: true });
});

app.post("/share", async (c) => {
  const b = await c.req.json<any>();
  const notebook = String(b.notebookId), circle = String(b.circleId);
  if (!SPACE_ID.test(notebook) || !SPACE_ID.test(circle) || ![null, "edit", "view"].includes(b.role))
    return c.json({ error: "Bad request" }, 400);
  const ok = await directory(c).setShare(c.var.user.id, notebook, circle, b.role, String(b.title ?? "").slice(0, 200));
  if (!ok) return c.json({ error: "Only the owner can share this notebook." }, 403);
  await c.env.SPACES.getByName(notebook).recheckAccess();
  return c.json({ ok: true });
});

app.use("/spaces/:id/*", async (c, next) => {
  if (!SPACE_ID.test(c.req.param("id")!)) return c.json({ error: "Not found" }, 404);
  await next();
});

app.get("/spaces/:id/ws", async (c) => {
  if (c.req.header("upgrade") !== "websocket") return c.text("Expected a WebSocket", 426);
  const id = c.req.param("id");
  const role = await directory(c).access(c.var.user.id, id);
  if (!role) return c.json({ error: "Not found" }, 404);
  const headers = new Headers(c.req.raw.headers);
  const who = { userId: c.var.user.id, name: c.var.user.name, role, circle: id.startsWith("g_") };
  headers.set("x-recto-who", encodeURIComponent(JSON.stringify(who)));
  return c.env.SPACES.getByName(id).fetch(new Request(c.req.raw.url, { headers }));
});

app.put("/spaces/:id/files/:file", async (c) => {
  const { id, file } = c.req.param();
  const role = await directory(c).access(c.var.user.id, id);
  if (!role || role === "view") return c.json({ error: "Not found" }, 404);
  const type = c.req.header("content-type") ?? "";
  if (!FILE_ID.test(file) || !FILE_TYPES.includes(type)) return c.json({ error: "Unsupported file" }, 400);
  if (Number(c.req.header("content-length") ?? 0) > MAX_FILE_BYTES) return c.json({ error: "File is too large" }, 413);
  const bytes = await c.req.arrayBuffer();
  if (bytes.byteLength > MAX_FILE_BYTES) return c.json({ error: "File is too large" }, 413);
  await c.env.SPACES.getByName(id).putFile(file, type, bytes);
  return c.json({ ok: true });
});

app.get("/spaces/:id/files/:file", async (c) => {
  const { id, file } = c.req.param();
  if (!(await directory(c).access(c.var.user.id, id))) return c.json({ error: "Not found" }, 404);
  const f = await c.env.SPACES.getByName(id).getFile(file);
  if (!f) return c.json({ error: "Not found" }, 404);
  return new Response(f.body, {
    headers: { "content-type": f.type, "cache-control": "private, max-age=31536000, immutable", "x-content-type-options": "nosniff" },
  });
});

app.onError((err, c) => {
  console.error(err);
  return c.json({ error: "Something broke on the server. Try again." }, 500);
});

export default app;
