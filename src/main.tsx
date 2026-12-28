import "@fontsource-variable/atkinson-hyperlegible-next/wght.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { startDrive } from "./lib/drive.ts";
import { boot } from "./lib/session.ts";
import { flushEverything } from "./lib/space.ts";
import "./styles.css";

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);

void boot().then(flushEverything).then(startDrive);
addEventListener("online", () => void flushEverything());
// Ask the browser not to clear notes when the device runs low on space.
void navigator.storage?.persist?.();
if (import.meta.env.PROD) void navigator.serviceWorker?.register("/sw.js").catch(() => {});
