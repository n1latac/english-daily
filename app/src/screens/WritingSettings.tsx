// Settings card of the writing check (P3-3): the Claude key and model, and the LanguageTool consent.
// The key is kept in this browser only (writing/config.ts) and is never exported, shared or sent anywhere but Anthropic.
import { useState, type CSSProperties } from "react";
import { useApp } from "../state/context";
import { CLAUDE_MODELS, deleteApiKey, loadApiKey, loadPrefs, maskKey, saveApiKey, savePrefs } from "../writing";

export default function WritingSettings({ style }: { style?: CSSProperties }) {
  const { t, notify } = useApp();
  const [key, setKey] = useState(loadApiKey);
  const [draft, setDraft] = useState("");
  const [prefs, setPrefs] = useState(loadPrefs);
  return (
    <section className="card wr-set" style={style} data-testid="wr-settings">
      <h2>{t.t("wr.set")}</h2>
      <p className="note">{t.t("wr.set.lead")}</p>
      <form className="field" onSubmit={(e) => { e.preventDefault(); if (!draft.trim()) return; saveApiKey(draft); setKey(draft.trim()); setDraft(""); notify(t.t("wr.set.saved")); }}>
        <label htmlFor="wr-key">{t.t("wr.set.key")}</label>
        <input id="wr-key" data-testid="wr-key" type="password" autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder="sk-ant-…" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <div className="row">
          <button type="submit" className="pill is-primary" data-testid="wr-key-save" disabled={!draft.trim()}>{t.t("wr.set.save")}</button>
          {key && <button type="button" className="pill" data-testid="wr-key-delete" onClick={() => { deleteApiKey(); setKey(""); notify(t.t("wr.set.deleted")); }}>{t.t("wr.set.delete")}</button>}
        </div>
        {key && <p className="note" data-testid="wr-key-have">{t.t("wr.set.have", { x: maskKey(key) })}</p>}
        {key && <p className="note">{t.t("talk.set")} <a href="#talk">{t.t("talk.open")}</a></p>}
      </form>
      <div className="field">
        <span className="card-label" id="wr-model-l">{t.t("wr.set.model")}</span>
        <div className="seg-ctl fit" role="group" aria-labelledby="wr-model-l" style={{ "--at": Math.max(0, CLAUDE_MODELS.indexOf(prefs.model as never)), "--n": CLAUDE_MODELS.length } as CSSProperties}>
          {CLAUDE_MODELS.map((m) => <button key={m} type="button" aria-pressed={prefs.model === m} onClick={() => setPrefs(savePrefs({ model: m }))}>{t.t(`wr.set.m.${m}`)}</button>)}
        </div>
      </div>
      {prefs.ltConsent && (
        <button type="button" className="link" onClick={() => setPrefs(savePrefs({ ltConsent: false }))}>{t.t("wr.set.ltOn")}</button>
      )}
    </section>
  );
}
