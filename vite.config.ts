import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { createHash } from "node:crypto";
import { defineConfig, type Plugin } from "vite";

/** Emits a service worker that precaches the built app so it opens offline. */
function offline(): Plugin {
  return {
    name: "recto-offline",
    apply: "build",
    applyToEnvironment: (env) => env.name === "client",
    generateBundle(_opts, bundle) {
      const files = Object.keys(bundle)
        .filter((f) => !f.endsWith(".map") && f !== "index.html")
        .map((f) => "/" + f);
      const list = ["/", "/manifest.webmanifest", "/icon.svg", ...files];
      const version = createHash("sha256").update(list.join()).digest("hex").slice(0, 12);
      this.emitFile({ type: "asset", fileName: "sw.js", source: sw(version, list) });
    },
  };
}

const sw = (version: string, list: string[]) => `
const CACHE = "recto-${version}";
const FILES = ${JSON.stringify(list)};
// The server answers a missing file with the home page. Kept as a script, that would break the app for good.
const real = (r, path) => r && r.ok && !(path.startsWith("/assets/") && (r.headers.get("content-type") || "").includes("text/html"));
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(FILES.map(async (f) => {
    const r = await fetch(f, { cache: "reload" });
    if (!real(r, f)) throw new Error("Not ready yet: " + f); // mid-deploy; the browser tries again later
    await c.put(f, r);
  }))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  // Keep the version before this one, so a tab opened before an update still finds its files.
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).slice(0, -1).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});
const saved = (path) => caches.open(CACHE).then((c) => c.match(path));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  if (e.request.mode === "navigate") return e.respondWith(fetch(e.request).catch(() => saved("/")));
  e.respondWith((async () => {
    const hit = (await saved(url.pathname)) || (await caches.match(e.request, { ignoreVary: true }));
    if (real(hit, url.pathname)) return hit;
    const r = await fetch(e.request);
    return r.ok && !real(r, url.pathname) ? new Response("Not found", { status: 404 }) : r;
  })());
});
`;

export default defineConfig(({ mode }) => ({
  plugins: [react(), offline(), ...(mode === "test" ? [] : [cloudflare()])],
  test: { include: ["test/**/*.test.ts"] },
}) as any);
