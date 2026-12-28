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
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  if (e.request.mode === "navigate") {
    e.respondWith(
      fetch(e.request).then((r) => {
        if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put("/", copy)); }
        return r;
      }).catch(() => caches.match("/")),
    );
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreVary: true }).then((hit) => hit || fetch(e.request)));
});
`;

export default defineConfig(({ mode }) => ({
  plugins: [react(), offline(), ...(mode === "test" ? [] : [cloudflare()])],
  test: { include: ["test/**/*.test.ts"] },
}) as any);
