// The «Friends and groups» part of the privacy page: loaded with the friends strings, shown while friends are on.
import type { CSSProperties } from "react";
import type { UiLang } from "../types";
import { frT } from "./strings";

export default function PrivacyPart({ lang, i }: { lang: UiLang; i: number }) {
  const t = frT(lang);
  return <li style={{ "--i": i } as CSSProperties} data-testid="pv-friends"><h2>{t("pv.title")}</h2><p>{t("pv.text")}</p></li>;
}
