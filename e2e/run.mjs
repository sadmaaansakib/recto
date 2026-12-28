// End-to-end check with two people in two browsers. Needs a running app:
//   npm run dev -- --port 5199   then   npm run e2e
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { PDFDocument, StandardFonts } from "pdf-lib";

const { chromium } = createRequire(import.meta.url)("playwright");
const URL_ = process.env.URL ?? "http://localhost:5199";
const OUT = new URL("./out/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const run = Date.now().toString(36);
const browser = await chromium.launch();
const errors = [];
const person = async (label, opts = {}) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: Number(process.env.SCALE ?? 1), acceptDownloads: true, ...opts });
  ctx.setDefaultTimeout(9000);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`${label}: ${e.stack}`));
  page.on("console", (m) => m.type() === "error" && !/401|404|net::ERR|WebSocket/.test(m.text()) && errors.push(`${label}: ${m.text()}`));
  return { ctx, page };
};
const step = async (name, f) => {
  try { await f(); console.log("ok  ", name); } catch (e) {
    console.log("FAIL", name, "\n", e.message);
    process.exitCode = 1;
    for (const [n, p] of Object.entries({ ana, ben })) await p.page.screenshot({ path: `${OUT}fail-${n}.png` }).catch(() => {});
    await browser.close();
    console.log(errors.join("\n"));
    process.exit(1);
  }
};
const shot = (p, name) => p.page.screenshot({ path: `${OUT}${name}.png` });
/** Counts live ink in a space straight from IndexedDB. */
const ink = (p, space) => p.page.evaluate((space) => new Promise((ok) => {
  const r = indexedDB.open("recto");
  r.onsuccess = () => {
    const q = r.result.transaction("recs").objectStore("recs").index("space").getAll(space);
    q.onsuccess = () => { r.result.close(); ok(q.result.filter((x) => x.kind === "el" && !x.del).map((x) => x.data.t + (x.data.s ? ":" + x.data.s : ""))); };
  };
}), space);
const until = async (f, what, ms = 8000) => {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) { last = await f(); if (last) return last; await new Promise((r) => setTimeout(r, 100)); }
  assert.fail("Timed out: " + what);
};
const surface = async (p) => (await p.page.locator(".ink-live").boundingBox());
const draw = async (p, pts, hold = 0) => {
  const b = await surface(p);
  const m = p.page.mouse;
  await m.move(b.x + pts[0][0], b.y + pts[0][1]);
  await m.down();
  for (const [x, y] of pts.slice(1)) await m.move(b.x + x, b.y + y, { steps: 6 });
  if (hold) await p.page.waitForTimeout(hold);
  await m.up();
};
const wave = (x, y, n = 8) => Array.from({ length: n }, (_, i) => [x + i * 14, y + (i % 2 ? -11 : 9)]);
const tool = (p, name) => p.page.getByRole("button", { name, exact: true }).click();
const nbId = (p) => new URL(p.page.url()).pathname.split("/")[2];

const ana = await person("ana");
const ben = await person("ben");
let notes, slides;

await step("start without an account", async () => {
  await ana.page.goto(URL_);
  await ana.page.getByText("Add your first course").click();
  await ana.page.getByLabel("Course name").fill("Discrete Mathematics");
  await ana.page.getByLabel("Code").fill("CSE 2213");
  const exam = new Date(Date.now() + 9 * 864e5).toISOString().slice(0, 10);
  await ana.page.getByLabel("Exam date").fill(exam);
  await ana.page.getByRole("button", { name: "Create course" }).click();
  await ana.page.getByRole("heading", { name: "Discrete Mathematics" }).waitFor();
});

await step("write, erase, undo and redo", async () => {
  await ana.page.getByRole("button", { name: "New notebook" }).click();
  await ana.page.getByLabel("Title").fill("Graph theory");
  await ana.page.getByRole("button", { name: "Create notebook" }).click();
  await ana.page.locator(".ink-live").waitFor();
  notes = nbId(ana);
  await ana.page.waitForTimeout(400);
  await draw(ana, wave(400, 200));
  await draw(ana, wave(400, 260));
  await until(async () => (await ink(ana, notes)).length === 2, "two strokes saved");
  await tool(ana, "Eraser");
  await draw(ana, [[395, 200], [520, 200]]);
  await until(async () => (await ink(ana, notes)).length === 1, "one erased");
  await tool(ana, "Undo");
  await until(async () => (await ink(ana, notes)).length === 2, "undo restores");
  await tool(ana, "Redo");
  await until(async () => (await ink(ana, notes)).length === 1, "redo erases");
  await tool(ana, "Undo");
});

await step("hold a rough box and it becomes a rectangle", async () => {
  await tool(ana, "Pen");
  await draw(ana, [[400, 330], [560, 333], [557, 420], [402, 417], [401, 332]], 700);
  await until(async () => (await ink(ana, notes)).includes("shape:rect"), "rectangle");
});

await step("typed text, highlighter, tape, lasso", async () => {
  await tool(ana, "Text");
  let b = await surface(ana);
  await ana.page.mouse.click(b.x + 640, b.y + 250);
  await ana.page.getByLabel("Text on page").fill("A tree with n vertices has n - 1 edges");
  await ana.page.mouse.click(b.x + 640, b.y + 620);
  await until(async () => (await ink(ana, notes)).includes("text"), "text saved");
  await tool(ana, "Highlighter");
  await draw(ana, [[640, 252], [830, 252]]);
  await tool(ana, "Tape: cover something, tap to reveal");
  await draw(ana, [[640, 380], [820, 412]]);
  await until(async () => (await ink(ana, notes)).includes("tape"), "tape saved");
  await tool(ana, "Lasso");
  await draw(ana, [[380, 170], [530, 170], [530, 290], [380, 290], [380, 172]]);
  await ana.page.getByRole("toolbar", { name: "Selection" }).waitFor();
  await tool(ana, "Duplicate");
  await until(async () => (await ink(ana, notes)).filter((t) => t === "stroke").length === 5, "two strokes copied");
  await shot(ana, "01-notebook");
  await ana.page.keyboard.press("Delete");
  await until(async () => (await ink(ana, notes)).filter((t) => t === "stroke").length === 3, "copies deleted");
});

await step("notes survive a reload", async () => {
  await ana.page.reload();
  await ana.page.locator(".ink-live").waitFor();
  assert.equal((await ink(ana, notes)).length, 6);
});

await step("import a PDF, find its text, cut out a problem", async () => {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.TimesRoman);
  for (const [i, t] of ["Lecture 4: Euler circuits", "Exercise 2. Show that a connected graph has an Euler circuit", "Hamiltonian paths"].entries()) {
    const p = pdf.addPage([595, 420]);
    p.drawText(t, { x: 50, y: 340, size: 19, font });
    if (i === 1) p.drawText("exactly when every vertex has even degree.", { x: 50, y: 312, size: 19, font });
  }
  await ana.page.getByLabel("Back").click();
  await ana.page.getByRole("button", { name: "New notebook" }).click();
  await ana.page.getByLabel("Or start from a PDF").setInputFiles({ name: "Lecture 4.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) });
  await ana.page.getByRole("button", { name: "Create notebook" }).click();
  await ana.page.getByText("1 of 3").waitFor();
  slides = nbId(ana);
  await ana.page.keyboard.press("Control+k");
  await ana.page.getByRole("searchbox").fill("even degree");
  await ana.page.getByRole("dialog").getByRole("button", { name: /even degree/ }).click();
  await ana.page.getByText("2 of 3").waitFor();
  await ana.page.waitForTimeout(900);
  await tool(ana, "Cut out a problem");
  await draw(ana, [[150, 130], [1080, 300]]);
  await ana.page.getByRole("heading", { name: "Save this as a problem" }).waitFor();
  await ana.page.waitForTimeout(200);
  await shot(ana, "02-cut");
  await ana.page.getByLabel("Title").fill("Euler circuit iff even degrees");
  await ana.page.getByLabel("Answer").fill("If a circuit exists, each visit uses two edges. Conversely, grow a trail until it closes, then splice in the rest.");
  await ana.page.getByRole("button", { name: "Save and solve now" }).click();
});

await step("solve it, check it, schedule the redo", async () => {
  await ana.page.getByRole("button", { name: "Start solving" }).click();
  await ana.page.locator(".ink-live").waitFor();
  await ana.page.waitForTimeout(400);
  await tool(ana, "Pen");
  await draw(ana, wave(200, 200, 14));
  await draw(ana, wave(200, 260, 10));
  await shot(ana, "03-solving");
  await ana.page.getByRole("button", { name: "Check my work" }).click();
  await ana.page.getByText("each visit uses two edges").waitFor();
  await shot(ana, "04-checking");
  await ana.page.getByRole("button", { name: /^Solid/ }).click();
  await ana.page.getByText("Next redo").or(ana.page.getByText("Challenge a circle with this")).first().waitFor();
});

await step("make an account and keep the local notes", async () => {
  await ana.page.goto(URL_ + "/account");
  await ana.page.getByLabel("Your name").fill("Ana");
  await ana.page.getByLabel("Username").fill("ana" + run);
  await ana.page.getByLabel("Password").fill("correct horse battery");
  await ana.page.getByRole("button", { name: "Create account" }).click();
  await ana.page.getByText("Synced").waitFor({ timeout: 15000 });
  await ana.page.getByText("Graph theory").waitFor();
});

let invite;
await step("start a circle and have a friend join by link", async () => {
  await ana.page.goto(URL_ + "/circles");
  await ana.page.getByLabel("Start a circle").fill("Algorithms group");
  await ana.page.getByRole("button", { name: "Start circle" }).click();
  invite = await ana.page.locator(".code").innerText();
  await ben.page.goto(URL_ + "/account");
  await ben.page.getByLabel("Your name").fill("Ben");
  await ben.page.getByLabel("Username").fill("ben" + run);
  await ben.page.getByLabel("Password").fill("another long password");
  await ben.page.getByRole("button", { name: "Create account" }).click();
  await ben.page.getByText("Synced").waitFor({ timeout: 15000 });
  await ben.page.goto(`${URL_}/join/${invite}`);
  await ben.page.getByRole("button", { name: "Join circle" }).click();
  await ben.page.getByRole("heading", { name: "Algorithms group" }).waitFor();
});

await step("share a notebook and write in it together", async () => {
  await ana.page.goto(`${URL_}/notebook/${notes}`);
  await ana.page.getByLabel("Share").click();
  await ana.page.getByLabel("Access for Algorithms group").selectOption("edit");
  await ana.page.getByText("Notebook shared").waitFor();
  await ana.page.getByLabel("Close").click();
  await ben.page.reload();
  await ben.page.getByRole("link", { name: /Graph theory/ }).click();
  await until(async () => (await ink(ben, notes)).length === 6, "Ben receives Ana's ink");
  await ana.page.getByTitle("Ben is here").waitFor();
  await ben.page.waitForTimeout(300);
  await tool(ben, "Pen");
  await draw(ben, wave(420, 520, 10));
  await until(async () => (await ink(ana, notes)).length === 7, "Ana receives Ben's stroke");
  const b = await surface(ben);
  await ben.page.mouse.move(b.x + 600, b.y + 500);
  await ben.page.mouse.move(b.x + 620, b.y + 520);
  await ana.page.waitForTimeout(300);
  await shot(ana, "05-together");
});

await step("write offline, sync when back", async () => {
  await ben.ctx.setOffline(true);
  await ben.page.getByText("Offline").waitFor();
  await draw(ben, wave(420, 600, 10));
  await until(async () => (await ink(ben, notes)).length === 8, "saved offline");
  assert.equal((await ink(ana, notes)).length, 7);
  await ben.ctx.setOffline(false);
  await until(async () => (await ink(ana, notes)).length === 8, "arrives after reconnecting", 20000);
});

await step("read-only sharing is enforced", async () => {
  await ana.page.getByLabel("Share").click();
  await ana.page.getByLabel("Access for Algorithms group").selectOption("view");
  await ana.page.getByText("Notebook shared").waitFor();
  await ben.page.getByText("You can read this notebook but not write in it.").waitFor();
  await ana.page.getByLabel("Close").click();
  // Skip the interface and push straight at the server.
  const reply = await ben.page.evaluate((nb) => new Promise((ok) => {
    const ws = new WebSocket(`ws://${location.host}/api/spaces/${nb}/ws`);
    ws.onopen = () => ws.send(JSON.stringify({ t: "push", recs: [{ id: "sneaky", kind: "el", parent: "x", rev: Date.now(), data: {} }] }));
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.t === "ack") { ws.close(); ok(m); } };
  }), notes);
  assert.deepEqual(reply.refused, ["sneaky"]);
});

await step("private notebooks and libraries stay private", async () => {
  const anaId = await ana.page.evaluate(() => fetch("/api/me").then((r) => r.json()).then((m) => m.user.id));
  const status = (path) => ben.page.evaluate((p) => fetch(p).then((r) => r.status), path);
  const wsAs = (id) => ben.page.evaluate((id) => new Promise((ok) => { const w = new WebSocket(`ws://${location.host}/api/spaces/${id}/ws`); w.onopen = () => ok("open"); w.onerror = () => ok("refused"); }), id);
  assert.equal(await wsAs(slides), "refused");
  assert.equal(await wsAs("u_" + anaId), "refused");
  assert.equal(await status(`/api/spaces/${slides}/files/abcdefghij`), 404);
  const cross = await fetch(`${URL_}/api/signin`, { method: "POST", headers: { origin: "https://evil.example", "content-type": "application/json" }, body: "{}" });
  assert.equal(cross.status, 403);
});

await step("challenge the circle; solutions stay sealed", async () => {
  await ana.page.goto(URL_);
  await ana.page.getByRole("link", { name: "Discrete Mathematics" }).first().click();
  await ana.page.getByRole("link", { name: /Euler circuit/ }).click();
  await ana.page.getByRole("button", { name: "Try again on a clean sheet" }).click();
  await ana.page.locator(".ink-live").waitFor();
  await ana.page.waitForTimeout(400);
  await draw(ana, wave(200, 200, 16));
  await draw(ana, [[220, 330], [380, 332], [378, 420], [221, 418], [220, 331]], 700);
  await ana.page.getByRole("button", { name: "Check my work" }).click();
  await ana.page.getByRole("button", { name: /^Easy/ }).click();
  await ana.page.getByRole("button", { name: "Challenge a circle with this" }).click();
  await ana.page.getByRole("button", { name: "Send challenge" }).click();
  await ana.page.getByRole("heading", { name: "Solutions" }).waitFor();

  await ben.page.goto(URL_ + "/circles");
  await ben.page.getByRole("link", { name: /Algorithms group/ }).click();
  await ben.page.getByRole("link", { name: /Euler circuit/ }).click();
  await ben.page.getByText("Sealed until you hand in yours").waitFor();
  await shot(ben, "06-sealed");
  const circle = new URL(ben.page.url()).pathname.split("/")[2];
  const stored = await ben.page.evaluate((space) => new Promise((ok) => {
    const r = indexedDB.open("recto");
    r.onsuccess = () => { const q = r.result.transaction("recs").objectStore("recs").index("space").getAll(space); q.onsuccess = () => { r.result.close(); ok(q.result.filter((x) => x.kind === "sub")); }; };
  }), circle);
  assert.equal(stored.length, 1);
  assert.equal(stored[0].data.sheets, undefined, "the sealed ink never reaches Ben's device");
});

await step("handing in opens everyone's solutions", async () => {
  await ben.page.getByRole("button", { name: "Solve it" }).click();
  await ben.page.getByRole("button", { name: "Start solving" }).click();
  await ben.page.locator(".ink-live").waitFor();
  await ben.page.waitForTimeout(400);
  await tool(ben, "Pen");
  await draw(ben, wave(200, 220, 12));
  await ben.page.getByRole("button", { name: "Check my work" }).click();
  await ben.page.getByRole("button", { name: /^Shaky/ }).click();
  await ben.page.getByRole("button", { name: "Hand in to your circle" }).click();
  await ben.page.locator(".solution .page-view").nth(1).waitFor();
  assert.equal(await ben.page.getByText("Sealed until").count(), 0);
  await ben.page.getByLabel("Comment").fill("Your box around the trail made it click.");
  await ben.page.getByRole("button", { name: "Post" }).click();
  await ana.page.getByText("made it click").waitFor();
  await ben.page.waitForTimeout(700);
  await shot(ben, "07-opened");
});

await step("a second device gets everything, PDF included", async () => {
  const tab = await person("tablet", { viewport: { width: 820, height: 1180 }, hasTouch: true });
  await tab.page.goto(URL_ + "/account");
  await tab.page.getByRole("button", { name: "I have an account" }).click();
  await tab.page.getByLabel("Username").fill("ana" + run);
  await tab.page.getByLabel("Password").fill("wrong password");
  await tab.page.getByRole("button", { name: "Sign in" }).click();
  await tab.page.getByText("Username or password is wrong").waitFor();
  await tab.page.getByLabel("Password").fill("correct horse battery");
  await tab.page.getByRole("button", { name: "Sign in" }).click();
  await tab.page.getByText("Synced").waitFor({ timeout: 15000 });
  await tab.page.goto(`${URL_}/notebook/${slides}`);
  await tab.page.getByText("1 of 3").waitFor();
  await until(() => tab.page.evaluate(() => {
    const c = document.querySelector(".ink canvas"), x = c.getContext("2d");
    const d = x.getImageData(0, 0, c.width, c.height).data;
    let dark = 0;
    for (let i = 0; i < d.length; i += 16) if (d[i] < 60 && d[i + 1] < 60 && d[i + 2] < 60) dark++;
    return dark > 60;
  }), "PDF text drawn on the second device");
  await shot(tab, "08-tablet");
  await tab.ctx.close();
});

await step("save a notebook as PDF", async () => {
  await ana.page.goto(`${URL_}/notebook/${notes}`);
  await ana.page.locator(".ink-live").waitFor();
  const [d] = await Promise.all([ana.page.waitForEvent("download"), (async () => { await tool(ana, "Make a PDF"); await tool(ana, "Make PDF"); await tool(ana, "Save PDF"); })()]);
  assert.equal(d.suggestedFilename(), "Graph theory.pdf");
});

await step("home and phone layouts", async () => {
  await ana.page.goto(URL_);
  await ana.page.getByRole("heading", { name: "Exams" }).waitFor();
  await shot(ana, "09-today");
  await ana.page.getByRole("link", { name: "Discrete Mathematics" }).first().click();
  await ana.page.waitForTimeout(200);
  await shot(ana, "10-course");
  await ana.page.setViewportSize({ width: 390, height: 844 });
  await ana.page.goto(URL_);
  await ana.page.getByRole("heading", { name: "Exams" }).waitFor();
  await shot(ana, "11-phone");
  await ana.page.goto(`${URL_}/notebook/${notes}`);
  await ana.page.waitForTimeout(700);
  await shot(ana, "12-phone-notebook");
});

await browser.close();
if (errors.length) { console.log("Page errors:\n" + errors.join("\n")); process.exitCode = 1; }
else console.log("No page errors.");
