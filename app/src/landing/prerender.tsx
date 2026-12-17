// Build-time only (vite.config.ts → prerender plugin): the landing as static HTML for index.html,
// /en/ and /uk/, so search engines and link previews see the text without running the app.
import { renderToString } from "react-dom/server";
import type { UiLang } from "../types";
import { makeT } from "../i18n";
import Landing from "./Landing";
import ThemeButton from "../components/ThemeButton";

export function renderLanding(lang: UiLang): string {
  return renderToString(<Landing lang={lang} hasProfile={false} Theme={ThemeButton} />);
}

export function seo(lang: UiLang) {
  const t = makeT(lang);
  return { title: t.t("seo.title"), description: t.t("seo.desc"), ogAlt: t.t("ln.routeAria") };
}
