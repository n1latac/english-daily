// «Поделиться прогрессом»: the learner picks what friends see, gets a `#/p/…` link and a PNG card.
// Its own chunk (canvas code included): loaded on the first tap of the share button.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useApp } from "../state/context";
import Sheet from "../components/Sheet";
import { DEFAULT_CHOICE, MAX_PHRASES, packSnapshot, type Packed, type ShareChoice } from "./snapshot";
import { recentPhrases, shareSource } from "./source";
import { canvasBlob, cardFileName, drawCard, type CardFormat } from "./card";
import { toggle } from "../setup/fields";
import { announce } from "../components/announce";
import "../styles/share.css";

type Flag = "streak" | "hours" | "map" | "level";
const FLAGS: Flag[] = ["streak", "hours", "map", "level"];
const FORMATS: CardFormat[] = ["story", "post"];
const v = (o: Record<string, string | number>) => o as CSSProperties;

export const siteHost = () => `${location.host}${location.pathname}`.replace(/\/(index\.html)?$/, "");

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function ShareSheet({ open, onClose }: { open: boolean; onClose(): void }) {
  const app = useApp();
  const { t, profile, history, stats, todayKey } = app;
  const [choice, setChoice] = useState<ShareChoice>(DEFAULT_CHOICE);
  const [nameText, setNameText] = useState(profile.name ?? "");
  const [phrasesOn, setPhrasesOn] = useState(false);
  const [packed, setPacked] = useState<Packed | null>(null);
  const [format, setFormat] = useState<CardFormat>("story");
  const [img, setImg] = useState<{ url: string; canvas: HTMLCanvasElement } | null>(null);
  const [copied, setCopied] = useState(false);
  const phrases = useMemo(() => recentPhrases(history, todayKey), [history, todayKey]);
  const src = useMemo(() => shareSource(app), [app]);
  const effective: ShareChoice = { ...choice, name: choice.name === null ? null : nameText, phrases: phrasesOn ? choice.phrases : [] };
  const key = JSON.stringify(effective);
  const empty = !effective.streak && !effective.hours && !effective.map && !effective.level && !effective.phrases.length && !effective.name?.trim();

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const h = setTimeout(() => {
      void packSnapshot(src, JSON.parse(key) as ShareChoice, location.href).then((p) => { if (alive) { setPacked(p); setCopied(false); } });
    }, 120);
    return () => { alive = false; clearTimeout(h); };
  }, [open, key, src]);

  useEffect(() => {
    if (!open || !packed) return;
    let alive = true;
    void drawCard(packed.snapshot, format, t, siteHost()).then((canvas) => { if (alive) setImg({ url: canvas.toDataURL("image/png"), canvas }); }, () => {});
    return () => { alive = false; };
  }, [open, packed, format, t]);

  const busy = useRef(false);
  const shareImage = async () => {
    if (!img || !packed || busy.current) return;
    busy.current = true;
    try {
      const blob = await canvasBlob(img.canvas);
      const file = new File([blob], cardFileName(packed.snapshot, format), { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], url: packed.url }).catch(() => {});
      else saveBlob(blob, file.name);
    } finally { busy.current = false; }
  };
  const copy = async () => {
    if (!packed) return;
    try { await navigator.clipboard.writeText(packed.url); setCopied(true); announce(t.t("dt.copied")); } catch { /* the other buttons still work */ }
  };
  const canShare = typeof navigator !== "undefined" && "share" in navigator;
  const set = (f: Flag) => setChoice((c) => ({ ...c, [f]: !c[f] }));
  const hints: Record<Flag, string> = {
    streak: t.t("sh.streakHint", { n: stats.streak, b: stats.bestStreak }),
    hours: t.t("sh.hoursHint", { h: t.hours(stats.totalMinutes), n: stats.activeDays, days: t.days(stats.activeDays) }),
    map: t.t("sh.mapHint"),
    level: `${profile.level} → ${profile.targetLevel}`,
  };

  return (
    <Sheet open={open} onClose={onClose} title={t.t("sh.button")} sub={t.t("sh.lead")} closeLabel={t.t("close")}>
      <div className="sh">
        <span className="card-label" id="sh-what">{t.t("sh.what")}</span>
        <div className="chips sh-opts" role="group" aria-labelledby="sh-what">
          <button type="button" className="chip tile" aria-pressed={choice.name !== null} style={v({ "--i": 0 })}
            onClick={() => setChoice((c) => ({ ...c, name: c.name === null ? "" : null }))}>
            <i aria-hidden="true" /><span><b>{t.t("sh.name")}</b><small>{nameText.trim() || t.t("sh.namePh")}</small></span>
          </button>
          {FLAGS.map((f, i) => (
            <button key={f} type="button" className="chip tile" aria-pressed={choice[f]} style={v({ "--i": i + 1 })} onClick={() => set(f)}>
              <i aria-hidden="true" /><span><b>{t.t(`sh.${f}`)}</b><small>{hints[f]}</small></span>
            </button>
          ))}
          <button type="button" className="chip tile" aria-pressed={phrasesOn} style={v({ "--i": 5 })} onClick={() => setPhrasesOn((x) => !x)}>
            <i aria-hidden="true" /><span><b>{t.t("sh.phrases")}</b><small>{t.t("sh.phrasesHint")}</small></span>
          </button>
        </div>
        {choice.name !== null && (
          <label className="inp sh-name is-in">
            <span className="sr">{t.t("sh.name")}</span>
            <input value={nameText} maxLength={40} placeholder={t.t("sh.namePh")} autoComplete="nickname"
              onChange={(e) => setNameText(e.target.value)} />
          </label>
        )}
        {phrasesOn && (
          <div className="sh-phrases is-in">
            {phrases.length === 0 ? <p className="dt-hint">{t.t("sh.noPhrases")}</p> : (
              <div className="chips" role="group" aria-label={t.t("sh.phrases")}>
                {phrases.map((p, i) => {
                  const on = choice.phrases.includes(p);
                  return (
                    <button key={p} type="button" className="chip" lang="en" aria-pressed={on} style={v({ "--i": Math.min(i, 12) })}
                      disabled={!on && choice.phrases.length >= MAX_PHRASES}
                      onClick={() => setChoice((c) => ({ ...c, phrases: toggle(c.phrases, p) }))}>
                      <i aria-hidden="true" />{p}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
        <p className="sh-lock"><svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="2" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></svg>{t.t("sh.notes")}</p>

        {empty ? <p className="dt-hint" role="status">{t.t("sh.empty")}</p> : (
          <>
            <div className="sh-img">
              <div className="seg-ctl" role="group" aria-label={t.t("sh.image")} style={v({ "--at": FORMATS.indexOf(format), "--n": 2 })}>
                {FORMATS.map((f) => <button key={f} type="button" aria-pressed={format === f} onClick={() => setFormat(f)}>{t.t(`sh.${f}`)}</button>)}
              </div>
              <figure className={`sh-prev is-${format}`}>
                {img ? <img key={img.url.length + format} src={img.url} alt={t.t("sh.imgAlt")} /> : <span className="sh-wait" aria-busy="true">{t.t("sh.wait")}</span>}
              </figure>
            </div>
            {packed && (packed.mapWeeks || packed.droppedPhrases > 0) && (
              <p className="sh-cut is-in" role="status">
                {packed.mapWeeks ? t.t("sh.cutMap", { n: packed.mapWeeks }) : ""}{packed.mapWeeks && packed.droppedPhrases ? " " : ""}
                {packed.droppedPhrases ? t.t("sh.cutPhrases", { n: packed.droppedPhrases }) : ""}
              </p>
            )}
            <div className="dt-actions">
              <button type="button" className="pill is-primary" disabled={!img} onClick={shareImage}>{canShare ? t.t("sh.imgShare") : t.t("sh.imgSave")}</button>
              {canShare && <button type="button" className="pill" disabled={!packed} onClick={() => packed && navigator.share({ url: packed.url }).catch(() => {})}>{t.t("dt.share")}</button>}
              <button type="button" className="pill" disabled={!packed} onClick={copy}>{t.t("dt.copyLink")}</button>
              {packed && <a className="pill ghost" data-testid="share-link" href={packed.url} target="_blank" rel="noopener">{t.t("sh.open")}</a>}
            </div>
            <p className="dt-hint" role="status">{copied ? t.t("dt.copied") : packed ? `${t.t("sh.link")}: ${t.t("sh.len", { n: packed.url.length })}` : t.t("sh.wait")}</p>
          </>
        )}
      </div>
    </Sheet>
  );
}
