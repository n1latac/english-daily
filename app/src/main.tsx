import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import App from "./App";
import { initPwa } from "./pwa/register";
import "./styles/tokens.css";
import "./styles/components.css";
import "./styles/screens.css";
import "./styles/setup.css";
import "./styles/motivation.css";
import "./styles/pwa.css";
import "./styles/writing.css";

// Landing styles: in the build they are inlined into index.html (vite.config.ts → prerender), so the
// render-blocking stylesheet stays within the first TCP window; in dev they load from here.
if (import.meta.env.DEV) void import("./styles/landing.css");

initPwa();

const root = document.getElementById("root")!;
const app = <StrictMode><App /></StrictMode>;
// The landing prerendered into index.html (vite.config.ts) and left visible by the inline script there
// is what the app renders first: hydrate it, so its nodes and their entrance animations stay as they are.
if (root.firstElementChild && !document.documentElement.classList.contains("no-pre")) hydrateRoot(root, app);
else createRoot(root).render(app);
