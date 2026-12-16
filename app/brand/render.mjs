#!/usr/bin/env node
// Renders brand/*.svg to the PNGs in public/ with headless Chrome (no npm dependencies).
//   node brand/render.mjs            # uses CHROME or the default macOS / Linux path
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const pub = resolve(here, "../public");
const chrome = process.env.CHROME ?? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync);
if (!chrome) throw new Error("Chrome not found: set CHROME=/path/to/chrome");

const jobs = [
  ["og.svg", "og.png", 1200, 630],
  ["icon.svg", "icon-192.png", 192, 192],
  ["icon.svg", "icon-512.png", 512, 512],
  ["icon.svg", "apple-touch-icon.png", 180, 180],
  ["icon-maskable.svg", "icon-maskable-512.png", 512, 512],
];
const tmp = mkdtempSync(join(tmpdir(), "ed-brand-"));
try {
  for (const [src, out, w, h] of jobs) {
    // An HTML wrapper lets the SVG load the woff2 fonts and fills the viewport exactly.
    const page = join(here, `.render-${out}.html`);
    writeFileSync(page, `<!doctype html><style>html,body{margin:0}img{display:block;width:${w}px;height:${h}px}</style><img src="${pathToFileURL(join(here, src))}">`);
    try {
      execFileSync(chrome, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files", `--user-data-dir=${tmp}`,
        "--force-device-scale-factor=1", `--window-size=${w},${h}`, "--virtual-time-budget=3000", `--screenshot=${join(pub, out)}`, pathToFileURL(page).href], { stdio: "pipe" });
    } finally { rmSync(page, { force: true }); }
    console.log(`public/${out}  ${w}×${h}`);
  }
} finally { rmSync(tmp, { recursive: true, force: true }); }
