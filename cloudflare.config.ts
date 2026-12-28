import { bindings, defineConfig, exports } from "cf/config";

export default defineConfig({
  worker: {
    name: "recto",
    entrypoint: "./worker/index.ts",
    compatibilityDate: "2026-12-17",
    assets: { notFoundHandling: "single-page-application", runWorkerFirst: ["/api/*"] },
    observability: { enabled: true },
    env: {
      DIRECTORY: bindings.durableObject({ worker: "recto", exportName: "Directory" }),
      SPACES: bindings.durableObject({ worker: "recto", exportName: "Space" }),
      // Set this to any phrase to require it when someone creates an account.
      SIGNUP_CODE: bindings.text(""),
    },
    exports: {
      Directory: exports.durableObject({ storage: "sqlite" }),
      Space: exports.durableObject({ storage: "sqlite" }),
    },
  },
});
