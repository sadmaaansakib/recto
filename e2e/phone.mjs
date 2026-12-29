// Every main screen at phone widths: nothing overlaps, and nothing runs off the side.
//   npm run build && npx vite preview --port 5198   then   node e2e/phone.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const URL_ = process.env.URL ?? "http://localhost:5198";
const OUT = new URL("./out/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
await Promise.all([360, 412].map(async (width) => {
  const ctx = await browser.newContext({ viewport: { width, height: 760 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  ctx.setDefaultTimeout(8000);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => { console.log(e.stack); process.exitCode = 1; });
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const look = async (name) => {
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${OUT}phone-${width}-${name}.png` });
    const bad = await page.evaluate(() => {
      const out = [], top = document.querySelector("dialog[open]") ?? document.body;
      // These two are meant to be swiped sideways.
      const scrolls = (e) => e.closest(".toolbar, .desk-head");
      const wide = top.scrollWidth - top.clientWidth;
      if (wide > 1) out.push(`${wide}px wider than its window`);
      const edge = top.getBoundingClientRect().right;
      for (const e of top.querySelectorAll("button, a, input:not(.sr), h1, h2, p, label")) {
        const r = e.getBoundingClientRect();
        if (r.width && (r.right > edge + 1 || r.left < -1) && !scrolls(e)) out.push(`off the side: ${e.textContent.slice(0, 40) || e.tagName}`);
      }
      // Every run of text, and whether any two cover each other.
      const boxes = [], w = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) {
        const n = w.currentNode, el = n.parentElement;
        if (!n.data.trim() || el.closest(".sr, .toasts, nav, .rail, style") || !el.checkVisibility()) continue;
        const g = document.createRange(); g.selectNodeContents(n);
        for (const r of g.getClientRects()) boxes.push({ n, t: n.data.slice(0, 30), l: r.left, r: r.right, y: r.top + r.height * 0.25, b: r.bottom - r.height * 0.25 });
      }
      for (const [i, a] of boxes.entries()) for (const c of boxes.slice(i + 1))
        if (a.n !== c.n && Math.min(a.r, c.r) - Math.max(a.l, c.l) > 2 && Math.min(a.b, c.b) - Math.max(a.y, c.y) > 2) out.push(`overlap: "${a.t}" and "${c.t}"`);
      return out;
    });
    assert.deepEqual(bad, [], `${name} at ${width}`);
  };
  try {
    await page.goto(URL_); await look("start");
    await page.goto(URL_ + "/account"); await look("sign-in");
    await page.goto(URL_ + "/circles"); await look("circles");
    await page.goto(URL_);
    await btn("Course").click();
    await page.getByLabel("Course name").fill("Design and analysis of algorithms"); await look("new-course");
    await btn("Create course").click();
    await page.waitForTimeout(300);
    if (!page.url().includes("/course/")) await page.getByRole("link", { name: /Design and analysis/ }).first().click();
    await look("course");
    await btn("New notebook").click(); await look("new-notebook");
    await page.getByLabel("Title").fill("Lecture notes on dynamic programming");
    await btn("Create notebook").click();
    await page.locator(".ink-live").waitFor(); await look("notebook");
    for (const [open, name] of [["Pen settings", "pen-settings"], ["Stickers", "stickers"], ["Shapes", "shapes"], ["Make a PDF", "pdf"], ["Add page", "add-page"], ["Page colour and lines", "style"], ["Share", "share"]]) {
      await btn(open).click(); await look(name); await btn("Close").click();
    }
    await btn("Pages").click(); await look("pages");
    await page.goto(URL_); await look("home");
    console.log("ok  ", `${width} px wide`);
  } catch (e) { await page.screenshot({ path: `${OUT}phone-fail-${width}.png` }); console.log("FAIL", e.message); process.exitCode = 1; }
}));
await browser.close();
