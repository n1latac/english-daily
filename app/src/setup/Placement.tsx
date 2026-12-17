// Placement test UI (P1-4) on top of src/placement (pure logic, content/placement.json).
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { LEVELS, type Level, type UiLang } from "../types";
import type { T } from "../i18n";
import { loadPlacementBank } from "../content";
import {
  answer, nextQuestion, progress, result, startPlacement,
  type PlacementBank, type PlacementOptions, type PlacementQuestion, type PlacementResult, type PlacementState,
} from "../placement";
import { nextLevel } from "../options";
import Icon from "../components/Icon";
import { TargetPicker } from "./fields";

/** speechSynthesis with an English voice (or voices not loaded yet). Without it listening questions are skipped. */
export function canSpeak(): boolean {
  if (typeof speechSynthesis === "undefined" || typeof SpeechSynthesisUtterance === "undefined") return false;
  const voices = speechSynthesis.getVoices();
  return !voices.length || voices.some((x) => x.lang.toLowerCase().startsWith("en"));
}

function speak(q: PlacementQuestion, onEnd: () => void) {
  if (!canSpeak() || !q.audio) return onEnd();
  const u = new SpeechSynthesisUtterance(q.audio);
  u.lang = "en-US";
  u.rate = q.level === "A1" || q.level === "A2" ? 0.85 : 1;
  u.onend = u.onerror = onEnd;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

/** "I ___ here" → I <gap/> here */
function Gapped({ text }: { text: string }) {
  const parts = text.split("___");
  return <>{parts.map((p, i) => <span key={i}>{p}{i < parts.length - 1 && <span className="gap" aria-label="___" />}</span>)}</>;
}

export function PlacementRun({ t, lang, seed, onDone, onQuit, options }: {
  t: T; lang: UiLang; seed: string; onDone(r: PlacementResult, askedIds: string[]): void; onQuit(): void;
  /** Fewer questions, another first level: the monthly re-check (P3-2). Read once, at the start. */
  options?: Partial<PlacementOptions>;
}) {
  const opts = useRef(options);
  const [state, setState] = useState<PlacementState | null>(null);
  const [noVoice, setNoVoice] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const done = useRef(false);

  useEffect(() => {
    let alive = true;
    loadPlacementBank().then((raw) => {
      if (!alive) return;
      const full = raw as unknown as PlacementBank;
      const voice = canSpeak();
      setNoVoice(!voice);
      const bank = voice ? full : { ...full, questions: full.questions.filter((q) => q.skill !== "listening") };
      setState(startPlacement(bank, seed, opts.current));
    });
    return () => { alive = false; if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel(); };
  }, [seed]);

  const q = useMemo(() => (state ? nextQuestion(state) : null), [state]);
  useEffect(() => {
    if (state && !q && !done.current) { done.current = true; onDone(result(state), state.answers.map((a) => a.id)); }
  }, [state, q, onDone]);
  useEffect(() => {
    if (q?.format === "listening") { setSpeaking(true); speak(q, () => setSpeaking(false)); }
  }, [q]);

  if (!state || !q) return <div className="loading" aria-busy="true"><i /></div>;
  const pr = progress(state);
  const pick = (i: number | null) => setState((s) => (s ? answer(s, q.id, i) : s));
  const say = () => { setSpeaking(true); speak(q, () => setSpeaking(false)); };

  return (
    <div className="pt" data-testid="placement">
      <h1 className="sr">{t.t("pt.title")}</h1>
      <div className="pt-head">
        <span className="overline">{t.t("pt.q", { n: pr.asked + 1, max: pr.max })}</span>
        <button type="button" className="link" onClick={onQuit}>{t.t("pt.quit")}</button>
      </div>
      <div className="bar pt-bar" aria-hidden="true"><div style={{ "--p": pr.asked / pr.max } as CSSProperties} /></div>
      {noVoice && pr.asked === 0 && <p className="hint">{t.t("pt.noVoice")}</p>}
      <div key={q.id} className="pt-q" lang="en">
        <p className="pt-instr" lang={lang}>{t.l(state.bank.instructions[q.format])}</p>
        {q.format === "reading" && q.passage && <blockquote className="passage">{q.passage}</blockquote>}
        {q.format === "listening" && (
          <button type="button" className={`say${speaking ? " is-speaking" : ""}`} onClick={say}>
            <i aria-hidden="true"><Icon name="play" /></i><span lang={lang}>{t.t("pt.listen")}</span>
          </button>
        )}
        {q.format === "error" ? (
          <p className="pt-parts" role="group" aria-label={q.prompt}>
            {q.options.map((o, i) => (
              <button key={i} type="button" className="pt-part" data-testid="pt-answer" style={{ "--i": i } as CSSProperties} onClick={() => pick(i)}>{o}</button>
            ))}
          </p>
        ) : (
          <>
            <p className="pt-prompt"><Gapped text={q.prompt} /></p>
            <div className="opts answers">
              {q.options.map((o, i) => (
                <button key={i} type="button" className="opt" data-testid="pt-answer" style={{ "--i": i } as CSSProperties} onClick={() => pick(i)}>
                  <span className="opt-dot" aria-hidden="true" /><span className="opt-txt"><b>{o}</b></span>
                </button>
              ))}
            </div>
          </>
        )}
        <button type="button" className="pill ghost" lang={lang} data-testid="pt-dont-know" onClick={() => pick(null)}>{t.t("pt.dontKnow")}</button>
      </div>
    </div>
  );
}

const CENTER = [-2, -1, 0, 1, 2];

/** Result: level (with a neighbour when unsure), strong and weak skills, suggested target. */
export function PlacementSummary({ t, r, onAccept, onRetake }: {
  t: T; r: PlacementResult; onAccept(level: Level, target: Level): void; onRetake(): void;
}) {
  const idx = LEVELS.indexOf(r.level);
  const unsure = r.confidence < 0.6;
  const nIdx = Math.min(LEVELS.length - 1, Math.max(0, r.theta > CENTER[idx] ? idx + 1 : idx - 1));
  const neighbour = LEVELS[nIdx === idx ? (idx ? idx - 1 : idx + 1) : nIdx];
  const [level, setLevel] = useState<Level>(r.level);
  const [target, setTarget] = useState<Level>(nextLevel(r.level));
  const choose = (l: Level) => { setLevel(l); setTarget(nextLevel(l)); };
  const skill = (s: string) => t.any(`skill.${s}`);
  return (
    <div className="pt-res" data-testid="pt-result" data-level={level}>
      <div className="res-head">
        <span className="res-lvl" aria-hidden="true">{level}</span>
        <div>
          <span className="overline">{t.t("pt.result")}</span>
          <h1>{level} · {t.any(`lvl.${level}`)}</h1>
          <p className="hint">{t.t("pt.score", { c: r.correct, n: r.asked })}</p>
        </div>
      </div>
      {unsure && (
        <div className="res-block">
          <p>{t.t("pt.maybe", { a: r.level, b: neighbour })}</p>
          <div className="chips levels" role="group" aria-label={t.t("p.level")}>
            {[r.level, neighbour].sort().map((l) => (
              <button key={l} type="button" className="chip lv" aria-pressed={level === l} onClick={() => choose(l)}><i aria-hidden="true" />{l}</button>
            ))}
          </div>
        </div>
      )}
      <div className="res-block skills">
        {r.strongSpots.length > 0 && <p><b>{t.t("pt.strong")}:</b> {r.strongSpots.map(skill).join(", ")}</p>}
        {r.weakSpots.length > 0 && <p><b>{t.t("pt.weak")}:</b> {r.weakSpots.map(skill).join(", ")}</p>}
        {!r.strongSpots.length && !r.weakSpots.length && <p>{t.t("pt.even")}</p>}
      </div>
      <div className="res-block">
        <p><b>{t.t("pt.suggest", { target: nextLevel(level) })}</b></p>
        <TargetPicker t={t} level={level} value={target} onChange={setTarget} />
      </div>
      <div className="row">
        <button type="button" className="pill is-primary" data-testid="pt-accept" onClick={() => onAccept(level, target)}>{t.t("pt.accept")}</button>
        <button type="button" className="pill ghost" onClick={onRetake}>{t.t("pt.retake")}</button>
      </div>
    </div>
  );
}
