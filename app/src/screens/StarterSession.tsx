// «5 phrases from the starter set» (UX audit, proposal 2): the first task of the first days, done
// right here. Five phrases of the level that are not in the deck yet: look, listen, flip, and each
// one goes into the deck when the learner moves on (nothing is lost if they leave halfway). After
// the last one the task is marked and the learner is back on the day.
import { useEffect, useState, type CSSProperties } from "react";
import { useApp } from "../state/context";
import { loadPhrases } from "../content";
import { splitStarter, starterEntries, type StarterEntry, type StarterSets } from "../srs";
import { canSpeak, useSpeaker } from "../components/speech";
import Bar from "../components/Bar";
import Icon from "../components/Icon";
import { vibrate } from "../components/motion";
import { announce } from "../components/announce";

export const SESSION_SIZE = 5;

/** «Listen»: the same round button as on the Phrases cards. */
function SpeakBtn({ text, speaker, label }: { text: string; speaker: ReturnType<typeof useSpeaker>; label: string }) {
  if (!canSpeak()) return null;
  return (
    <button type="button" className={`speak${speaker.speaking === text ? " is-on" : ""}`} aria-label={label} aria-pressed={speaker.speaking === text}
      onClick={(e) => { e.stopPropagation(); speaker.say(text); }}>
      <Icon name="sound" />
    </button>
  );
}

type Item = StarterEntry & { example: string; tr: string };

export default function StarterSession() {
  const app = useApp();
  const { t, profile, deck, cards, content, todayKey } = app;
  const [items, setItems] = useState<Item[] | null>(null);
  const [at, setAt] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const speaker = useSpeaker(deck.prefs.voice, deck.prefs.slow);
  // the in-app starter activity (engine/day.ts places it); found by its rule, so this chunk needs no engine
  const act = content.activities.find((a) => a.inApp === "starter");
  const STARTER_ID = act?.id ?? "vocab-starter";

  // opened from a task down the day: start at the top, where the way back is
  useEffect(() => { scrollTo({ top: 0 }); }, []);
  // the five are picked once, when the session opens: cards added on the way do not shift the list
  useEffect(() => {
    let alive = true;
    loadPhrases().then((raw) => {
      if (!alive) return;
      const sets = raw as unknown as StarterSets;
      const byEn = new Map((sets.levels[profile.level] ?? []).map((p) => [p.en, p]));
      const { fresh } = splitStarter(deck, starterEntries(sets, profile.level, profile.uiLang));
      setItems(fresh.slice(0, SESSION_SIZE).map((e) => {
        const p = byEn.get(e.front);
        return { ...e, example: p?.example ?? "", tr: profile.uiLang === "en" ? "" : e.back };
      }));
    }).catch(() => { if (alive) setItems([]); });
    return () => { alive = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const finish = (n: number) => {
    const open = app.plan(todayKey).items.some((i) => i.activityId === STARTER_ID) && !app.history[todayKey]?.done[STARTER_ID];
    if (open) app.toggle(todayKey, STARTER_ID, true);
    app.notify(n ? t.t("st.done", { n: deck.cards.length + 1 }) : t.t("sr.marked", { x: act ? t.l(act.title) : "" }));
    location.hash = "#today";
  };

  const next = () => {
    if (!items) return;
    const it = items[at];
    cards.addMany([{ front: it.front, back: it.back, tags: it.tags }]);
    vibrate();
    if (at + 1 >= items.length) { finish(items.length); return; }
    setAt(at + 1);
    setFlipped(false);
    announce(t.t("st.card", { n: at + 2, total: items.length }));
  };

  const head = (
    <div className="screen-head">
      <div>
        <a className="link st-back" href="#today"><Icon name="left" />{t.t("tab.today")}</a>
        <h1 className="h1">{act ? t.l(act.title) : t.t("tab.phrases")}</h1>
      </div>
    </div>
  );

  if (!items) return <div className="starter">{head}<div className="loading" aria-busy="true"><i /></div></div>;
  const list = items;
  if (!list.length) {
    return (
      <div className="starter" data-testid="starter-session">
        {head}
        <div className="card ph-empty">
          <p className="sub">{t.t("st.none")}</p>
          <button type="button" className="pill is-primary" data-testid="starter-mark" onClick={() => finish(0)}><Icon name="check" />{t.t("st.mark")}</button>
        </div>
      </div>
    );
  }

  const it = list[at];
  const last = at + 1 === list.length;
  return (
    <div className="starter review" data-testid="starter-session">
      {head}
      <div className="review-progress">
        <Bar value={at / list.length} label={t.t("st.card", { n: at + 1, total: list.length })} />
        <span aria-hidden="true">{at + 1} / {list.length}</span>
      </div>
      <div className="fc-wrap" style={{ "--depth": Math.min(2, list.length - at - 1) } as CSSProperties}>
        {list.length - at > 2 && <i className="fc-under u2" aria-hidden="true" />}
        {list.length - at > 1 && <i className="fc-under u1" aria-hidden="true" />}
        <div key={at} className={`fc${flipped ? " is-flipped" : ""}`} data-testid="starter-card">
          <div className="fc-in" role="button" tabIndex={-1} aria-label={flipped ? undefined : t.t("ph.tapFlip")} onClick={() => setFlipped(true)}>
            <div className="fc-face front" aria-hidden={flipped}>
              <span className="fc-tag">{t.t("st.card", { n: at + 1, total: list.length })}</span>
              <p className="fc-text" lang="en">{it.front}</p>
              <SpeakBtn text={it.front} speaker={speaker} label={t.t("ph.listen", { x: it.front })} />
            </div>
            <div className="fc-face back" aria-hidden={!flipped} aria-live="polite">
              {flipped && <>
                <p className="fc-text">{it.tr || it.front}</p>
                {it.example && <small className="fc-note en" lang="en">{it.example}</small>}
                <SpeakBtn text={it.example || it.front} speaker={speaker} label={t.t("ph.listen", { x: it.example || it.front })} />
              </>}
            </div>
          </div>
        </div>
      </div>
      <div className="review-actions">
        {!flipped
          ? <button type="button" className="pill is-primary big" data-testid="starter-show" onClick={() => setFlipped(true)}>{t.t("ph.show")}</button>
          : <button type="button" className="pill is-primary big" data-testid="starter-next" onClick={next}>{t.t(last ? "st.last" : "st.next")}<Icon name="right" /></button>}
        {!flipped && <p className="hint">{t.t("ph.tapFlip")}</p>}
      </div>
    </div>
  );
}
