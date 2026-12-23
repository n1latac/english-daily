#!/usr/bin/env node
// Checks the links of the built site (app/dist) offline: no external address is fetched.
// Looks at href/src and og:/twitter: meta URLs in every .html, the sitemap, robots.txt and the
// web app manifest. A local file must exist, under BASE_PATH as it was built. A "#name" link must
// name a screen of the app (ROUTES, from src/state/useHashView.ts and src/App.tsx) or an id on its page.
// Usage: BASE_PATH=/english-daily/ SITE_URL=https://example.org/english-daily node scripts/check-links.mjs [dist]
// Without SITE_URL, absolute links are treated as external. With it, links to that site are local.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const DIST = resolve(process.argv[2] ?? join(here, "..", "dist"));
const BASE = normalizeBase(process.env.BASE_PATH ?? "/");
const SITE = (process.env.SITE_URL ?? "").trim().replace(/\/+$/, "");
// Hash screens of the app: keep in step with SCREENS (src/state/useHashView.ts) and the pages in src/App.tsx.
const ROUTES = new Set(["today", "phrases", "calendar", "plan", "stats", "settings", "recheck", "write", "talk", "start", "privacy", "about", "account", "friends"]);

function normalizeBase(p) {
  const t = p.trim().replace(/^\/+|\/+$/g, "");
  return t ? `/${t}/` : "/";
}

if (!existsSync(join(DIST, "index.html"))) {
  console.error(`check-links: no build in ${DIST} (run npm run build first)`);
  process.exit(2);
}

const files = new Set();
(function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else files.add(relative(DIST, p).split(sep).join("/"));
  }
})(DIST);

const cache = new Map();
const text = (rel) => {
  if (!cache.has(rel)) cache.set(rel, readFileSync(join(DIST, rel), "utf8"));
  return cache.get(rel);
};

const errors = [];
let local = 0;
let external = 0;

function attrUrls(src) {
  return [...src.matchAll(/\s(?:href|src)\s*=\s*(["'])(.*?)\1/g)].map((m) => m[2]);
}

function metaUrls(src) {
  return [...src.matchAll(/<meta\b[^>]*>/g)].flatMap(([tag]) => {
    const key = /(?:property|name)=["'](og:image|og:url|twitter:image)["']/.exec(tag);
    const val = /content=["']([^"']*)["']/.exec(tag);
    return key && val ? [val[1]] : [];
  });
}

/** Checks one reference found in `from` (a file under DIST); `dir` is that file's folder. */
function checkRef(from, raw, dir) {
  const value = raw.trim();
  if (!value || /^(mailto:|tel:|data:|blob:|javascript:)/i.test(value)) return;

  // An absolute address: local only when it is inside SITE_URL (then it is a path of the site root).
  let siteRoot = false;
  let path = value;
  if (/^(https?:)?\/\//i.test(value)) {
    const inSite = SITE && (value === SITE || value.startsWith(`${SITE}/`) || value.startsWith(`${SITE}#`) || value.startsWith(`${SITE}?`));
    if (!inSite) {
      external++;
      return;
    }
    path = value.slice(SITE.length) || "/";
    siteRoot = true;
  }

  const hashAt = path.indexOf("#");
  const pathPart = (hashAt < 0 ? path : path.slice(0, hashAt)).split("?")[0];
  const hash = hashAt < 0 ? "" : path.slice(hashAt + 1);

  let rel;
  if (pathPart === "") {
    rel = from; // "#name" on the same page
  } else if (siteRoot) {
    rel = pathPart.replace(/^\/+/, "");
  } else if (pathPart.startsWith("/")) {
    if (!`${pathPart}/`.startsWith(BASE)) {
      errors.push(`${from}: ${raw} — outside BASE_PATH (${BASE})`);
      return;
    }
    rel = pathPart.slice(BASE.length);
  } else {
    rel = posix.normalize(posix.join(dir || ".", pathPart)).replace(/^\.\/?$/, "").replace(/^\.\//, "");
    if (rel === ".." || rel.startsWith("../")) {
      errors.push(`${from}: ${raw} — points outside the site`);
      return;
    }
  }

  const target = rel === "" || rel.endsWith("/") ? `${rel}index.html` : rel;
  if (!files.has(target)) {
    errors.push(`${from}: ${raw} — no such file (${target})`);
    return;
  }
  if (hash && hash !== "/" && !ROUTES.has(hash.replace(/^\//, "")) && target.endsWith(".html")) {
    const id = hash.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (!new RegExp(`\\sid=["']${id}["']`).test(text(target))) {
      errors.push(`${from}: ${raw} — unknown screen or anchor "${hash}"`);
      return;
    }
  }
  local++;
}

// Every .html page: links, sources and social-preview URLs.
for (const f of [...files].filter((x) => x.endsWith(".html")).sort()) {
  const src = text(f);
  const dir = posix.dirname(f) === "." ? "" : posix.dirname(f);
  for (const v of [...attrUrls(src), ...metaUrls(src)]) checkRef(f, v, dir);
}

// Web app manifest: start_url, icons, shortcuts, screenshots (scope and id are not fetched).
if (files.has("manifest.webmanifest")) {
  const collect = (node) => {
    if (Array.isArray(node)) return node.flatMap(collect);
    if (node && typeof node === "object") {
      return Object.entries(node).flatMap(([k, v]) => (["src", "url", "start_url"].includes(k) && typeof v === "string" ? [v] : collect(v)));
    }
    return [];
  };
  for (const v of collect(JSON.parse(text("manifest.webmanifest")))) checkRef("manifest.webmanifest", v, "");
}

// Sitemap: every <loc> and hreflang alternate; robots.txt: the Sitemap line.
if (files.has("sitemap.xml")) {
  const src = text("sitemap.xml");
  for (const m of src.matchAll(/<loc>([^<]*)<\/loc>/g)) checkRef("sitemap.xml", m[1], "");
  for (const v of attrUrls(src)) checkRef("sitemap.xml", v, "");
}
if (files.has("robots.txt")) {
  for (const m of text("robots.txt").matchAll(/^Sitemap:\s*(\S+)/gim)) checkRef("robots.txt", m[1], "");
}

if (errors.length) {
  console.error(`check-links: ${errors.length} broken link(s):`);
  for (const e of errors) console.error(`  ${e}`);
  process.exit(1);
}
console.log(`check-links: ${local} local links ok, ${external} external not fetched (BASE_PATH=${BASE}).`);
