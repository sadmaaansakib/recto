// The writing tools, PDF window and Google Drive copies, with a stand-in for Google.
//   npm run build && npx vite preview --port 5198   then   node e2e/notes.mjs
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { PDFDocument } from "pdf-lib";
const { chromium } = createRequire(import.meta.url)("playwright");
const URL_ = process.env.URL ?? "http://localhost:5198";
const OUT = new URL("./out/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: Number(process.env.SCALE ?? 1), acceptDownloads: true });
ctx.setDefaultTimeout(8000);
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.stack));
const ok = (s) => console.log("ok  ", s);
const shot = (n) => page.screenshot({ path: `${OUT}${n}.png` });
const btn = (name, exact = true) => page.getByRole("button", { name, exact });
const until = async (f, what, ms = 9000) => { for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(80)) if (await f()) return; await shot("fail-notes"); assert.fail("Timed out: " + what); };
const recs = (kind) => page.evaluate(([space, kind]) => new Promise((done) => {
  const r = indexedDB.open("recto");
  r.onsuccess = () => { const q = r.result.transaction("recs").objectStore("recs").index("space").getAll(space); q.onsuccess = () => { r.result.close(); done(q.result.filter((x) => x.kind === kind && !x.del).map((x) => x.data)); }; };
}), [page.url().split("/")[4], kind]);
const els = () => recs("el");
const draw = async (pts) => {
  const b = await page.locator(".ink-live").boundingBox(), m = page.mouse;
  await m.move(b.x + pts[0][0], b.y + pts[0][1]);
  await m.down();
  for (const [x, y] of pts.slice(1)) await m.move(b.x + x, b.y + y, { steps: 5 });
  await m.up();
};
try {
  await page.goto(URL_ + "/account");
  await page.getByLabel("Your name").fill("Cam");
  await page.getByLabel("Username").fill("cam" + Date.now().toString(36));
  await page.getByLabel("Password").fill("a long enough password");
  await btn("Create account").click();
  await page.getByText("Synced").waitFor({ timeout: 15000 });
  await page.getByRole("button", { name: "New course" }).first().click();
  await page.getByLabel("Course name").fill("Physics");
  await btn("Create course").click();
  await btn("New notebook").click();
  await page.getByLabel("Title").fill("Waves");
  await page.getByRole("radio", { name: "Cream" }).click();
  await page.waitForTimeout(150);
  await shot("20-papers");
  await btn("Create notebook").click();
  await page.locator(".ink-live").waitFor();
  await page.waitForTimeout(400);
  const book = page.url();
  assert.equal((await recs("page"))[0].tint, "#fbf5e3"); ok("a notebook on tinted paper");

  await draw([[300, 220], [700, 220]]);
  await page.getByRole("radio", { name: "Pen 4, Pencil" }).click();
  await draw([[300, 280], [420, 260], [560, 300], [700, 270]]);
  await until(async () => (await els()).map((e) => e.nib).sort().join() === "ball,pencil", "two pens");
  await btn("New pen").click();
  await page.getByLabel("Any colour").fill("#ff00aa");
  await draw([[300, 340], [700, 345]]);
  await until(async () => (await els()).some((e) => e.c === "#ff00aa" && e.nib === "pencil"), "a new pen in any colour");
  assert.equal(await page.getByRole("radiogroup", { name: "My pens" }).getByRole("radio").count(), 5); ok("a case of pens, any colour");
  const pens = page.getByRole("radiogroup", { name: "My pens" }).getByRole("radio");
  await btn("New pen").click();
  await btn("Delete this pen").click();
  assert.equal(await pens.count(), 5);
  assert.equal(await pens.nth(4).getAttribute("aria-checked"), "true"); ok("delete a pen, and the next one is in hand");
  await shot("28-pens");

  await btn("Eraser").click();
  await btn("Only what I touch").click();
  await draw([[500, 200], [500, 240]]);
  await until(async () => (await els()).filter((e) => e.nib === "ball").length === 2, "line split in two");
  await btn("Undo").click();
  await until(async () => (await els()).filter((e) => e.nib === "ball").length === 1, "undo joins it"); ok("rub out part of a line, and undo it in one step");
  await btn("Redo").click();

  await btn("Pen").click();
  await draw([[290, 338], [710, 342], [295, 346], [705, 340], [292, 345], [708, 341], [300, 338]]);
  await until(async () => !(await els()).some((e) => e.c === "#ff00aa"), "scribbled away");
  assert.equal((await els()).length, 3); ok("scribble to erase takes only what it covers");

  await btn("Stickers").click();
  await shot("21-stickers");
  await page.getByRole("radio", { name: "💡" }).click();
  await draw([[800, 260], [800, 260]]);
  await until(async () => (await els()).some((e) => e.text === "💡"), "sticker placed");
  await btn("Lasso").click();
  await btn("Writing").click();
  await draw([[250, 180], [900, 180], [900, 420], [250, 420], [250, 185]]);
  await page.getByRole("toolbar", { name: "Selection" }).waitFor();
  await page.keyboard.press("Delete");
  await until(async () => (await els()).length === 3 && !(await els()).some((e) => e.t === "text"), "only the sticker went");
  await btn("Undo").click();
  await btn("Writing").click(); ok("stickers, and a lasso that picks by type");

  await btn("Page colour and lines").click();
  await page.getByRole("radio", { name: "Pale blue" }).click();
  await until(async () => (await recs("page"))[0].tint === "#eaf3fb", "colour changed");
  await page.getByRole("radio", { name: "Cream" }).click();
  await page.getByRole("radio", { name: "Isometric" }).click();
  await shot("29-style");
  await btn("Done").click();
  await until(async () => (await recs("page"))[0].paper === "iso", "paper changed");
  assert.equal((await recs("page")).length, 1);
  await btn("Pages").click();
  await btn("Duplicate page").click();
  await until(async () => (await recs("page")).length === 2 && (await els()).length === 8, "page copied with its ink");
  await btn("Pages").click();
  for (const paper of ["Week plan", "Day plan", "Music", "To do"]) { await btn("Add page").click(); await page.getByRole("radio", { name: paper }).click(); await page.waitForTimeout(150); }
  assert.equal((await recs("page")).length, 6);
  await btn("Page colour and lines").click();
  await page.getByRole("radio", { name: "Pale green" }).click();
  await btn("Use on all 6 pages").click();
  await until(async () => (await recs("page")).every((p) => p.paper === "todo" && p.tint === "#eaf5ec"), "every page changed");
  ok("change paper, duplicate a page, planner pages");
  await shot("22-planner");
  await page.goto(book);
  await page.locator(".ink-live").waitFor();
  await btn("Pen").click();
  await btn("Night mode").click();
  await page.waitForTimeout(300);
  await shot("23-night");
  await btn("Light paper").click();
  await page.waitForTimeout(200);
  await shot("24-writing");

  await btn("Make a PDF").click();
  await page.getByRole("radio", { name: "Choose" }).click();
  await page.getByLabel("Page numbers").fill("9");
  await btn("Make PDF").click();
  await page.getByText("Type page numbers from 1 to 6").waitFor();
  await page.getByLabel("Page numbers").fill("1, 3-4");
  await page.getByText("Plain white pages").click();
  await shot("25-pdf");
  await btn("Make PDF").click();
  const [d] = await Promise.all([page.waitForEvent("download"), btn("Save PDF").click()]);
  assert.equal(d.suggestedFilename(), "Waves.pdf");
  assert.equal((await PDFDocument.load(readFileSync(await d.path()))).getPageCount(), 3); ok("PDF of chosen pages");

  // Google Drive. Only Google itself is pretend: the client code is the real thing.
  const files = new Map();
  let refuse = 0;
  await ctx.route("**/api/me", async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, json: { ...(await a.json()), drive: { ready: true, on: true, admin: false } } }); });
  await ctx.route("**/api/drive/token", (r) => r.fulfill({ json: { token: "t0k", expires: Date.now() + 3.6e6 } }));
  await ctx.route("https://www.googleapis.com/**", async (r) => {
    const q = r.request(), u = new URL(q.url()), id = u.pathname.split("/files/")[1], cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (q.method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
    assert.equal(q.headers().authorization, "Bearer t0k");
    const say = (json, status = 200) => r.fulfill({ status, json, headers: cors });
    if (refuse) { refuse--; return say({ error: { errors: [{ reason: "backendError" }] } }, 503); }
    if (q.method() === "POST") { const n = "f" + (files.size + 1); files.set(n, { ...q.postDataJSON(), trashed: false, saves: 0 }); return say({ id: n }); }
    const f = files.get(id);
    if (!f) return say({}, 404);
    if (q.method() === "GET") return say({ trashed: f.trashed });
    if (u.pathname.startsWith("/upload/")) { f.body = q.postDataBuffer(); f.saves++; } else Object.assign(f, q.postDataJSON(), u.searchParams.get("addParents") ? { parents: [u.searchParams.get("addParents")] } : {});
    return say({ id });
  });
  const pdfs = () => [...files.values()].filter((f) => f.mimeType === "application/pdf");
  await page.goto(book);
  await page.locator(".ink-live").waitFor();
  await page.getByText("Synced").waitFor();
  const now = async () => { await btn("Make a PDF").click(); await btn("Save to Drive now").click(); };
  await now();
  await page.getByText("Saved to Google Drive").waitFor();
  await page.getByText("is kept in").waitFor();
  await shot("26-drive");
  await btn("Close").click();
  assert.deepEqual([...files.values()].map((f) => f.name), ["Recto", "Physics", "Waves.pdf"]);
  assert.deepEqual([files.get("f2").parents, files.get("f3").parents], [["f1"], ["f2"]]);
  assert.equal((await PDFDocument.load(pdfs()[0].body)).getPageCount(), 6); ok("Drive gets Recto / Physics / Waves.pdf");

  // Leaving after a change updates the same file by itself. The first try fails.
  refuse = 1;
  await draw([[300, 500], [700, 505]]);
  await page.getByLabel("Back").click();
  await until(() => refuse === 0, "first try refused", 14000);
  await page.goto(URL_ + "/account");
  await until(() => pdfs()[0].saves === 2, "saved again after reopening", 16000);
  assert.equal(pdfs().length, 1);
  await page.waitForTimeout(300);
  await shot("27-account"); ok("updates by itself, survives a refusal and a restart, and never makes a second copy");

  // Rename moves nothing and uploads nothing; a file put in the bin is made again.
  await page.goto(book);
  await btn("Waves").click();
  await page.getByLabel("Title").fill("Waves and optics");
  await btn("Save details").click();
  await until(() => pdfs()[0].name === "Waves and optics.pdf", "renamed in Drive", 9000);
  assert.equal(pdfs()[0].saves, 2);
  files.get("f3").trashed = true;
  await now();
  await until(() => pdfs().length === 2 && pdfs()[1].saves === 1, "made again after being binned"); await page.locator(".desk-head h1").getByText("Waves and optics").waitFor(); ok("rename from the title follows, and a binned copy is replaced");
} catch (e) {
  await shot("fail-notes");
  console.log("FAIL", e.message);
  process.exitCode = 1;
}
await browser.close();
if (errors.length) { console.log(errors.join("\n")); process.exitCode = 1; } else console.log("No page errors.");
