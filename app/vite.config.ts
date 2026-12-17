/// <reference types="vitest/config" />
import { defineConfig, type HtmlTagDescriptor, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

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

export default defineConfig({
  base,
  plugins: [react(), htmlExtras()],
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
