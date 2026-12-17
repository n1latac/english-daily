/// <reference types="vitest/config" />
import { defineConfig, type HtmlTagDescriptor, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

/**
 * BASE_PATH — where the site lives on the host. Locally and by default it is "/";
 * the GitHub Pages workflow sets it to "/<repo>/" (from actions/configure-pages).
 * SITE_URL — absolute origin + path of the deployed site, used for og:image and canonical
 * links, which must be absolute. Empty locally: those tags then hold root-relative URLs.
 */
const base = normalizeBase(process.env.BASE_PATH ?? "/");
const siteUrl = (process.env.SITE_URL ?? "").replace(/\/+$/, "");

function normalizeBase(p: string): string {
  const trimmed = p.trim().replace(/^\/+|\/+$/g, "");
  return trimmed ? `/${trimmed}/` : "/";
}

/**
 * Fills %SITE_URL% in index.html and adds <link rel="modulepreload"> for the lazily
 * imported content chunks, so they download in parallel with the main bundle instead
 * of after it (one network round trip less before the first real screen).
 */
function htmlExtras(): Plugin {
  return {
    name: "english-daily:html-extras",
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        const out = html.replaceAll("%SITE_URL%", siteUrl || base.replace(/\/$/, ""));
        if (!ctx.bundle) return out;
        const tags: HtmlTagDescriptor[] = Object.values(ctx.bundle)
          .filter((c) => c.type === "chunk" && c.isDynamicEntry && /[\\/]content(-stub)?[\\/][^\\/]+\.json$/.test(c.facadeModuleId ?? ""))
          .map((c) => ({ tag: "link", attrs: { rel: "modulepreload", crossorigin: true, href: base + c.fileName }, injectTo: "head" }));
        // A page opened right at #settings needs the settings chunk for its first screen: start it
        // with the main bundle, not after it (only then: other visitors don't pay for it).
        const settings = Object.values(ctx.bundle).find((c) => c.type === "chunk" && /[\\/]screens[\\/]Settings\.tsx$/.test(c.facadeModuleId ?? ""));
        if (settings?.type === "chunk") {
          const files = [settings.fileName, ...settings.imports.filter((f) => { const c = ctx.bundle![f]; return c?.type === "chunk" && !c.isEntry && !/^assets\/react-/.test(f); })];
          tags.push({
            tag: "script", injectTo: "head",
            children: `if(location.hash==="#settings")${JSON.stringify(files.map((f) => base + f))}.forEach(function(h){var l=document.createElement("link");l.rel="modulepreload";l.crossOrigin="";l.href=h;document.head.appendChild(l)})`,
          });
        }
        return { html: out, tags };
      },
    },
    // GitHub Pages serves 404.html for unknown paths. The app routes by hash (#calendar),
    // so any deep path such as /<repo>/calendar is sent back to the app root, keeping the hash.
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "404.html",
        source: `<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>English Daily</title><meta name="robots" content="noindex">` +
          `<script>location.replace(${JSON.stringify(base)} + location.hash)</script>` +
          `<meta http-equiv="refresh" content="0; url=${base}"></head><body><a href="${base}">English Daily</a></body></html>\n`,
      });
    },
  };
}

/**
 * Landing prerender and SEO. The app routes by #hash, so crawlers and link previews would see an
 * empty <div id="root">. At build time the landing (src/landing/Landing.tsx) is rendered to HTML
 * with React on the server and put into #root, once per language: / (ru), /en/, /uk/ — each with
 * its own <html lang>, title, description, canonical, og:* and JSON-LD; hreflang links tie them
 * together. Plus sitemap.xml and robots.txt. In dev the placeholders get the Russian texts, no prerender.
 * The inline script in index.html hides the prerendered copy when the app will show something else.
 */
type Lang = "ru" | "uk" | "en";
const LANGS: Lang[] = ["ru", "uk", "en"];
const OG_LOCALE: Record<Lang, string> = { ru: "ru_RU", uk: "uk_UA", en: "en_GB" };
const esc = (x: string) => x.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const pageUrl = (l: Lang) => `${siteUrl || base.replace(/\/$/, "")}/${l === "ru" ? "" : `${l}/`}`;

interface Seo { title: string; description: string; ogAlt: string }
function fill(html: string, lang: Lang, seo: Seo, body: string): string {
  const ld = {
    "@context": "https://schema.org", "@type": "WebApplication", name: "English Daily", url: pageUrl(lang),
    description: seo.description, inLanguage: lang, applicationCategory: "EducationalApplication",
    operatingSystem: "Any (web browser)", browserRequirements: "Requires JavaScript", isAccessibleForFree: true,
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  };
  return html
    .replaceAll("%LANG%", lang).replaceAll("%SEO_TITLE%", esc(seo.title)).replaceAll("%SEO_DESC%", esc(seo.description))
    .replaceAll("%OG_ALT%", esc(seo.ogAlt)).replaceAll("%OG_LOCALE%", OG_LOCALE[lang]).replaceAll("%CANONICAL%", pageUrl(lang))
    .replace("%JSONLD%", () => JSON.stringify(ld).replace(/</g, "\\u003c"))
    .replace("%PRERENDER%", () => body);
}

function prerender(): Plugin {
  let root = ".";
  return {
    name: "english-daily:prerender",
    configResolved(c) { root = c.root; },
    enforce: "post", // after vite:build-html, so index.html in the bundle already has its script and css tags
    transformIndexHtml: {
      order: "post",
      // dev server: no prerender, Russian meta
      handler(html, ctx) {
        if (ctx.bundle) return html;
        return fill(html, "ru", { title: "English Daily", description: "", ogAlt: "" }, "");
      },
    },
    async generateBundle(_, bundle) {
      const index = bundle["index.html"];
      if (!index || index.type !== "asset") return;
      // landing.css is not in the main stylesheet (src/main.tsx): inlined here, after it, for the first paint
      const { transform } = await import("lightningcss");
      const css = transform({ filename: "landing.css", code: readFileSync(resolve(root, "src/styles/landing.css")), minify: true }).code.toString();
      const template = String(index.source).replace("</head>", () => `<style>${css}</style>\n</head>`);
      const { createServer } = await import("vite");
      const server = await createServer({
        configFile: false, root, base, logLevel: "error", appType: "custom",
        server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true, include: [] },
      });
      try {
        const mod = await server.ssrLoadModule("/src/landing/prerender.tsx");
        for (const lang of LANGS) {
          const html = fill(template, lang, mod.seo(lang), mod.renderLanding(lang));
          if (lang === "ru") index.source = html;
          else this.emitFile({ type: "asset", fileName: `${lang}/index.html`, source: html });
        }
      } finally {
        await server.close();
      }
      const robots = `User-agent: *\nAllow: /\n${siteUrl ? `Sitemap: ${siteUrl}/sitemap.xml\n` : ""}`;
      this.emitFile({ type: "asset", fileName: "robots.txt", source: robots });
      if (siteUrl) {
        const alt = LANGS.map((l) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${pageUrl(l)}"/>`).join("\n");
        const urls = LANGS.map((l) => `  <url>\n    <loc>${pageUrl(l)}</loc>\n${alt}\n    <xhtml:link rel="alternate" hreflang="x-default" href="${pageUrl("ru")}"/>\n  </url>`);
        this.emitFile({
          type: "asset", fileName: "sitemap.xml",
          source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join("\n")}\n</urlset>\n`,
        });
      }
    },
  };
}

/**
 * Service worker (P2-1), without a library: src/pwa/sw.ts is bundled on its own into
 * dist/sw.js after the app is written, with the list of every output file to precache
 * and a version = hash of their contents (a new deploy → a new worker → «обновить»).
 * Not in dev: the dev server has no worker, so nothing is cached while you edit.
 */
// the /en/ and /uk/ landings are for search engines and first visits: offline, the worker answers them with index.html
const NO_PRECACHE = new Set(["sw.js", "404.html", "og.png", "robots.txt", "sitemap.xml", "en/index.html", "uk/index.html"]);

function pwa(): Plugin {
  let outDir = "dist", root = ".";
  return {
    name: "english-daily:pwa",
    apply: "build",
    configResolved(c) { root = c.root; outDir = resolve(c.root, c.build.outDir); },
    async writeBundle() {
      const files: string[] = [];
      const walk = (dir: string) => {
        for (const e of readdirSync(dir, { withFileTypes: true })) {
          const p = join(dir, e.name);
          if (e.isDirectory()) walk(p);
          else files.push(relative(outDir, p).split("\\").join("/"));
        }
      };
      walk(outDir);
      // licences, maps and the store screenshots are never needed offline
      // google*.html: Search Console ownership file, only for Google's check
      const list = files.filter((f) => !NO_PRECACHE.has(f) && !/\.(map|txt)$/.test(f) && !/^google[0-9a-f]+\.html$/.test(f) && !f.startsWith("screenshots/")).sort();
      const hash = createHash("sha256");
      for (const f of list) hash.update(f).update(readFileSync(join(outDir, f)));
      const version = hash.digest("hex").slice(0, 12);
      const urls = list.map((f) => (f === "index.html" ? "./" : f));

      const { build } = await import("vite");
      const out = await build({
        configFile: false,
        logLevel: "warn",
        build: {
          write: false,
          emptyOutDir: false,
          target: "es2020",
          minify: true,
          lib: { entry: resolve(root, "src/pwa/sw.ts"), formats: ["iife"], name: "edsw", fileName: () => "sw.js" },
        },
      });
      const res = Array.isArray(out) ? out[0] : out;
      const chunk = "output" in res ? res.output.find((o) => o.type === "chunk") : undefined;
      if (!chunk || chunk.type !== "chunk") throw new Error("pwa: service worker build failed");
      const code = `self.__PRECACHE=${JSON.stringify(urls)};\n` + chunk.code.replaceAll("__VERSION__", version);
      writeFileSync(join(outDir, "sw.js"), code);
    },
  };
}

export default defineConfig({
  base,
  plugins: [react(), htmlExtras(), prerender(), pwa()],
  build: {
    target: "es2022",
    cssCodeSplit: true,
    rolldownOptions: {
      output: {
        // React rarely changes: a separate chunk stays cached across deploys of the app code.
        codeSplitting: {
          groups: [{ name: "react", test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/ }],
        },
      },
    },
  },
  // the content library lives in /content at the repo root, next to app/
  server: { fs: { allow: [".."] } },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
