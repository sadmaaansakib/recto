// Pen, touch, offline start and a heavy notebook, against the production build:
//   npm run build && npx vite preview --port 5198   then   node e2e/device.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const URL_ = process.env.URL ?? "http://localhost:5198";
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 820, height: 1180 }, hasTouch: true, deviceScaleFactor: Number(process.env.SCALE ?? 1) });
ctx.setDefaultTimeout(9000);
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.stack));
await page.goto(URL_);
await page.getByRole("button", { name: "Notebook" }).click();
await page.getByRole("button", { name: "Create notebook" }).click();
await page.locator(".ink-live").waitFor();
await page.waitForTimeout(400);
const space = page.url().split("/").pop();
const els = () => page.evaluate((space) => new Promise((ok) => {
  const r = indexedDB.open("recto");
  r.onsuccess = () => { const q = r.result.transaction("recs").objectStore("recs").index("space").getAll(space); q.onsuccess = () => { r.result.close(); ok(q.result.filter((x) => x.kind === "el" && !x.del).map((x) => x.data)); }; };
}), space);
const cdp = await ctx.newCDPSession(page);
const touch = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
const swipe = async (from, to) => {
  await touch("touchStart", [from]);
  for (let i = 1; i <= 8; i++) await touch("touchMove", [[from[0] + ((to[0] - from[0]) * i) / 8, from[1] + ((to[1] - from[1]) * i) / 8]]);
  await touch("touchEnd", []);
  await page.waitForTimeout(150);
};
const pen = (pts, buttons = 1) => page.evaluate(({ pts, buttons }) => {
  const c = document.querySelector(".ink-live"), r = c.getBoundingClientRect();
  const fire = (type, [x, y, pressure], b) => c.dispatchEvent(new PointerEvent(type, { pointerId: 77, pointerType: "pen", isPrimary: true, bubbles: true, cancelable: true, clientX: r.left + x, clientY: r.top + y, pressure, buttons: b, button: type === "pointermove" ? -1 : 0 }));
  fire("pointerdown", pts[0], buttons);
  for (const p of pts.slice(1)) fire("pointermove", p, buttons);
  fire("pointerup", pts.at(-1), 0);
}, { pts, buttons });
const shotHash = () => page.locator(".ink canvas").first().evaluate((c) => { let h = 0; for (const x of c.toDataURL()) h = (h * 31 + x.charCodeAt(0)) | 0; return h; });
const ok = (s) => console.log("ok  ", s);

await swipe([300, 300], [500, 340]);
assert.equal((await els()).length, 1); ok("a finger draws when no pen has been used");

await pen([[300, 420, 0.1], [340, 430, 0.4], [400, 425, 0.9], [470, 440, 0.3]]);
await page.waitForTimeout(150);
let list = await els();
assert.equal(list.length, 2);
const swing = (e) => { const v = e.p.filter((_, i) => i % 3 === 2); return Math.max(...v) - Math.min(...v); };
const newest = (l) => l.reduce((a, b) => (b.z > a.z ? b : a));
const low = swing(newest(list));
assert.ok(low > 0.2 && low < 0.35, `low pressure swing ${low}`); ok("the pen records gentle pressure by default");
for (const [level, min, max] of [["High", 0.75, 0.85], ["Off", 0, 0]]) {
  await page.getByRole("button", { name: "Pen settings" }).click();
  await page.getByRole("dialog").getByRole("radio", { name: level, exact: true }).click();
  await page.getByRole("button", { name: "Close" }).click();
  await pen([[300, 520, 0.1], [340, 530, 0.4], [400, 525, 0.9], [470, 540, 0.3]]);
  await page.waitForTimeout(150);
  const got = swing(newest(await els()));
  assert.ok(got >= min && got <= max, `${level} swing ${got}`);
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(150);
}
ok("pressure can be turned up or off");

// The same handwriting with each pen, for looking at; the ballpoint is the default.
assert.equal(newest(await els()).nib, "ball");
const script = (x, y) => {
  const out = [[], [], []];
  for (let i = 0; i <= 150; i++) out[0].push([x + i * 1.1 - Math.sin(i / 6) * 11, y - Math.cos(i / 6) * (i % 76 > 38 ? 22 : 12), 0.25 + 0.4 * Math.abs(Math.sin(i / 12))]);
  const w = [[0, -20], [10, 14], [22, -14], [34, 14], [46, -20]];
  for (let k = 0; k < 4; k++) for (let i = 0; i <= 10; i++) out[1].push([x + 205 + w[k][0] + ((w[k + 1][0] - w[k][0]) * i) / 10, y + w[k][1] + ((w[k + 1][1] - w[k][1]) * i) / 10, 0.5]);
  for (let i = 0; i <= 44; i++) out[2].push([x + 300 + 15 * Math.cos(i / 6.6), y + 15 * Math.sin(i / 6.6), 0.4]);
  return out;
};
for (const [n, name] of ["Ballpoint", "Fountain pen", "Pencil", "Brush pen"].entries()) {
  await page.getByRole("button", { name: "Pen settings" }).click();
  await page.getByRole("dialog").getByRole("radio", { name: "Low", exact: true }).click();
  await page.getByRole("dialog").getByRole("radio", { name, exact: true }).click();
  if (!n) await page.screenshot({ path: new URL("./out/14-pen-settings.png", import.meta.url).pathname });
  await page.getByRole("button", { name: "Close" }).click();
  for (const s of script(180, 640 + n * 90)) await pen(s);
}
await page.waitForTimeout(150);
await page.screenshot({ path: new URL("./out/17-pens.png", import.meta.url).pathname, clip: { x: 150, y: 640, width: 420, height: 400 } });
assert.deepEqual((await els()).sort((a, b) => a.z - b.z).slice(-12).map((e) => e.nib ?? "brush"), ["ball", "ball", "ball", "fountain", "fountain", "fountain", "pencil", "pencil", "pencil", "brush", "brush", "brush"]);
for (let i = 0; i < 12; i++) await page.keyboard.press("Control+z");
await page.waitForTimeout(150);
assert.equal((await els()).length, 2); ok("ballpoint, fountain pen, pencil and brush all write");

// A hand resting on the page while writing must not move it.
const word = [[200, 900, 0.5], [240, 910, 0.5], [280, 900, 0.5]];
const undoWord = async () => { await page.keyboard.press("Control+z"); await page.waitForTimeout(100); };
const calm = await shotHash();
await pen(word);
await swipe([500, 1000], [500, 800]);
await undoWord();
assert.equal(await shotHash(), calm);
await page.waitForTimeout(900);
await touch("touchStart", [[500, 1000]]);
await touch("touchMove", [[504, 1006]]);
await page.waitForTimeout(80);
assert.equal(await shotHash(), calm);
await touch("touchMove", [[500, 960]]);
await touch("touchMove", [[500, 900]]);
await page.waitForTimeout(80);
assert.notEqual(await shotHash(), calm);
await pen(word);
await touch("touchMove", [[500, 700]]);
await touch("touchEnd", []);
await undoWord();
assert.equal(await shotHash(), calm); ok("a resting hand doesn't move the page, before, during or after a stroke");
await page.waitForTimeout(900);

const before = await shotHash();
await swipe([400, 800], [400, 500]);
assert.equal((await els()).length, 2);
assert.notEqual(await shotHash(), before); ok("after the pen, a finger scrolls instead of drawing");
await swipe([400, 500], [400, 860]);

await page.waitForTimeout(100);
const setScroll = async () => { await page.getByRole("button", { name: "Pen settings" }).click(); await page.getByText("Scroll with one finger").click(); await page.getByRole("button", { name: "Close" }).click(); };
await setScroll();
const fixed = await shotHash();
await swipe([400, 800], [400, 500]);
await page.waitForTimeout(100);
assert.equal(await shotHash(), fixed); ok("one-finger scrolling can be turned off");

const zoomed = await shotHash();
await touch("touchStart", [[350, 500], [450, 500]]);
for (let i = 1; i <= 6; i++) await touch("touchMove", [[350 - i * 15, 500], [450 + i * 15, 500]]);
await touch("touchEnd", []);
await page.waitForTimeout(150);
assert.notEqual(await shotHash(), zoomed);
assert.equal((await els()).length, 2); ok("two fingers zoom without leaving marks");
await setScroll();
await page.keyboard.press("Control+0");
await page.waitForTimeout(150);

// The pen's side button erases, whatever tool is selected.
const mark = [[200, 700, 0.5], [260, 702, 0.5], [320, 700, 0.5]];
await pen(mark);
await page.waitForTimeout(100);
assert.equal((await els()).length, 3);
await pen([[250, 690, 0.5], [250, 701, 0.5], [250, 712, 0.5]], 2);
await page.waitForTimeout(100);
assert.equal((await els()).length, 2); ok("the pen's side button erases");

// Every shape in the picker, drawn on its own page.
const base = (await els()).length;
await page.getByRole("button", { name: "Add page" }).click();
await page.getByRole("radio", { name: "Blank" }).click();
await page.waitForTimeout(300);
const openPicker = () => page.getByRole("button", { name: "Shapes" }).click();
await openPicker();
const names = await page.getByRole("dialog").getByRole("radio").allInnerTexts();
await page.screenshot({ path: new URL("./out/15-shape-picker.png", import.meta.url).pathname });
for (const [i, name] of names.entries()) {
  if (i) await openPicker();
  await page.getByRole("dialog").getByRole("radio", { name: name.trim(), exact: true }).click();
  const x = 70 + (i % 4) * 180, y = 220 + Math.floor(i / 4) * 150;
  await pen([[x, y, 0.5], [x + 60, y + 50, 0.5], [x + 130, y + 95, 0.5]]);
}
await page.waitForTimeout(200);
const kinds = new Set((await els()).filter((e) => e.t === "shape").map((e) => e.s));
assert.equal(kinds.size, names.length);
await page.screenshot({ path: new URL("./out/16-shapes.png", import.meta.url).pathname });
for (const _ of names) await page.keyboard.press("Control+z");
await page.waitForTimeout(200);
assert.equal((await els()).length, base); ok(`all ${names.length} shapes draw and undo`);

await page.waitForFunction(() => navigator.serviceWorker.controller);
await ctx.setOffline(true);
await page.reload();
await page.locator(".ink-live").waitFor();
assert.equal((await els()).length, 2); ok("opens with no internet");
await ctx.setOffline(false);

// Updates: a bad saved file is ignored, a missing one is an error, and the version before is kept.
const upd = await page.evaluate(async () => {
  const name = (await caches.keys())[0], c = await caches.open(name);
  const path = (await c.keys()).map((r) => new URL(r.url).pathname).find((p) => /assets\/pdf-/.test(p));
  await c.put(path, new Response("<!doctype html>", { headers: { "content-type": "text/html" } }));
  const healed = await import(path).then(() => true, () => false);
  const missing = (await fetch("/assets/pdf-gone.js")).status;
  // A second scope gets its own install, since the worker in use cannot be reinstalled.
  await caches.delete(name);
  await caches.open("recto-older"); await caches.open("recto-before");
  const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/icon.svg" });
  for (let i = 0; i < 100 && reg.active?.state !== "activated"; i++) await new Promise((ok) => setTimeout(ok, 50));
  await new Promise((ok) => setTimeout(ok, 200));
  await reg.unregister();
  return { healed, missing, kept: (await caches.keys()).map((k) => (k === name ? "now" : k)).sort() };
});
assert.deepEqual(upd, { healed: true, missing: 404, kept: ["now", "recto-before"] }); ok("updates don't break an open tab or keep a bad file");

// 4,000 strokes is about ten full pages of writing; put them all on one.
await page.evaluate((space) => new Promise((done) => {
  const r = indexedDB.open("recto");
  r.onsuccess = () => {
    const tx = r.result.transaction("recs", "readwrite"), st = tx.objectStore("recs"), q = st.index("space").getAll(space);
    q.onsuccess = () => {
      const parent = q.result.find((x) => x.kind === "page").id;
      for (let n = 0; n < 4000; n++) {
        const x = 90 + (n % 50) * 13, y = 60 + Math.floor(n / 50) * 12, pts = [];
        for (let i = 0; i < 24; i++) pts.push(x + i * 0.4, y + Math.sin(i / 2 + n) * 4, 0.3 + (i % 5) / 10);
        st.put({ space, id: "bulk" + n, kind: "el", parent, rev: n + 1, data: { t: "stroke", tool: "pen", nib: "ball", c: "#16233f", w: 2.4, p: pts, z: n } });
      }
    };
    tx.oncomplete = () => { r.result.close(); done(); };
  };
}), space);
const t0 = Date.now();
await page.reload();
await page.locator(".ink-live").waitFor();
await page.waitForTimeout(800);
const frames = await page.evaluate(async () => {
  const c = document.querySelector(".ink-live"), out = [];
  for (let i = 0; i < 40; i++) {
    c.dispatchEvent(new WheelEvent("wheel", { deltaY: i < 20 ? 12 : -12, bubbles: true, cancelable: true }));
    const a = performance.now();
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
    out.push(performance.now() - a);
  }
  return out.sort((a, b) => a - b);
});
console.log(`      4,000 strokes on one page: scroll frame median ${frames[20].toFixed(1)} ms, slowest ${frames[39].toFixed(1)} ms (software rendering)`);
await page.screenshot({ path: new URL("./out/13-heavy.png", import.meta.url).pathname });
await browser.close();
if (errors.length) { console.log(errors.join("\n")); process.exitCode = 1; } else console.log("No page errors.");
