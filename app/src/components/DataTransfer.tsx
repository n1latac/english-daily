import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useApp } from "../state/context";
import { LocalStorage } from "../storage";
import type { Deck } from "../srs";
import {
  applyImport, backupFileName, backupText, decodeShare, encodeShare, importLegacyTracker, parseImport,
  sharePayload, shareUrl, summarize, type ImportMode, type ImportResult,
} from "../storage/transfer";
import type { History, Profile } from "../types";
import { encodeQr, qrPath } from "../lib/qr";
import type { MsgKey } from "../i18n";
import Sheet from "./Sheet";
import "../styles/transfer.css";

/** localStorage key of the old personal page (site/index.html): { start, days }. */
const LEGACY_KEY = "english-daily-mine";
/** Bigger codes get hard to scan off a laptop screen; past this we offer a file or the link. */
const QR_MAX_VERSION = 30;

/** Writes the result and reloads, so every screen starts from the new data. */
async function commit(next: { profile: Profile; history: History; phrases: Deck }) {
  const s = new LocalStorage();
  await s.saveProfile(next.profile);
  await s.saveHistory(next.history);
  await s.savePhrases(next.phrases);
  history.replaceState(null, "", `${location.pathname}${location.search}#today`);
  location.reload();
}

function download(profile: Profile, history: History, phrases: Deck) {
  const url = URL.createObjectURL(new Blob([backupText(profile, history, undefined, phrases)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = backupFileName();
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** «Импортировать данные?»: preview, replace/merge, confirm. Also shows why a file was refused. */
function ImportSheet({ result, onClose }: { result: ImportResult | null; onClose(): void }) {
  const { t, profile, history, deck } = useApp();
  const localDays = summarize(history).days;
  const [mode, setMode] = useState<ImportMode>(localDays ? "merge" : "replace");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (result) setMode(localDays ? "merge" : "replace"); }, [result, localDays]);

  const last = useRef(result);
  if (result) last.current = result;
  const r = last.current; // keep content while the sheet slides away
  if (!r) return null;

  if (!r.ok) {
    return (
      <Sheet open={!!result} onClose={onClose} title={t.t("dt.errTitle")} closeLabel={t.t("close")}>
        <p className="dt-err" role="alert">{t.t(`dt.err.${r.error}` as MsgKey)}</p>
        <div className="dt-actions"><button type="button" className="pill" onClick={onClose}>{t.t("close")}</button></div>
      </Sheet>
    );
  }
  const s = summarize(r.data.history);
  const modes: ImportMode[] = ["replace", "merge"];
  return (
    <Sheet open={!!result} onClose={onClose} title={t.t("dt.importTitle")} sub={t.t(`dt.src.${r.data.source}` as MsgKey)} closeLabel={t.t("close")}>
      <div className="dt-preview">
        {s.days > 0 ? (
          <>
            <b>{s.days}</b>
            <span>{t.t("dt.preview", { days: t.days(s.days) })}<br />{t.t("dt.period", { from: t.short(s.from!), to: t.short(s.to!) })}</span>
          </>
        ) : <span>{t.t("dt.previewEmpty")}</span>}
      </div>
      <span className="card-label" id="dt-mode">{t.t("dt.mode")}</span>
      <div className="seg-ctl dt-seg" role="group" aria-labelledby="dt-mode" style={{ "--at": modes.indexOf(mode), "--n": 2 } as CSSProperties}>
        {modes.map((m) => <button key={m} type="button" data-testid={`import-mode-${m}`} aria-pressed={mode === m} onClick={() => setMode(m)}>{t.t(`dt.${m}`)}</button>)}
      </div>
      <p key={mode} className="dt-hint is-swap">
        {mode === "merge" ? t.t("dt.mergeHint")
          : localDays ? t.t("dt.replaceHint", { n: localDays, days: t.days(localDays) }) : t.t("dt.replaceHintEmpty")}
      </p>
      <div className="dt-actions">
        <button type="button" className="pill is-primary" data-testid="import-confirm" disabled={busy}
          onClick={() => { setBusy(true); void commit(applyImport({ profile, history, phrases: deck }, r.data, mode)); }}>
          {t.t("dt.import")}
        </button>
        <button type="button" className="pill" onClick={onClose}>{t.t("dt.cancel")}</button>
      </div>
    </Sheet>
  );
}

type QrState = { url: string; matrix: boolean[][] | null } | null;

function QrSheet({ open, onClose }: { open: boolean; onClose(): void }) {
  const { t, profile, history, deck } = useApp();
  const [qr, setQr] = useState<QrState>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setCopied(false);
    void encodeShare(profile, history, deck).then((payload) => {
      if (!alive) return;
      const url = shareUrl(location.href, payload);
      setQr({ url, matrix: encodeQr(url, "L", QR_MAX_VERSION) });
    });
    return () => { alive = false; };
  }, [open, profile, history, deck]);

  const copy = async () => {
    if (!qr) return;
    try { await navigator.clipboard.writeText(qr.url); setCopied(true); } catch { /* clipboard blocked: the share button is still there */ }
  };
  const share = typeof navigator !== "undefined" && "share" in navigator;
  const side = qr?.matrix ? qr.matrix.length + 8 : 0;

  return (
    <Sheet open={open} onClose={onClose} title={t.t("dt.qrTitle")} sub={qr?.matrix === null ? undefined : t.t("dt.qrSub")} closeLabel={t.t("close")}>
      {!qr ? <p className="dt-hint" aria-busy="true">{t.t("dt.qrWait")}</p>
        : qr.matrix ? (
          <figure className="dt-qr">
            <svg viewBox={`0 0 ${side} ${side}`} role="img" aria-label={t.t("dt.qrAria")} shapeRendering="crispEdges">
              <rect width={side} height={side} className="bg" />
              <path d={qrPath(qr.matrix)} className="fg" />
            </svg>
          </figure>
        ) : <p className="dt-hint">{t.t("dt.qrTooBig")}</p>}
      {qr && (
        <>
          <div className="dt-actions">
            {qr.matrix === null && <button type="button" className="pill is-primary" onClick={() => download(profile, history, deck)}>{t.t("dt.download")}</button>}
            {share && <button type="button" className="pill" onClick={() => navigator.share({ url: qr.url }).catch(() => {})}>{t.t("dt.share")}</button>}
            <button type="button" className="pill" onClick={copy}>{t.t("dt.copyLink")}</button>
          </div>
          <p className="dt-hint" role="status">{copied ? t.t("dt.copied") : t.t("dt.linkWarn")}</p>
        </>
      )}
    </Sheet>
  );
}

/** «Данные»: download, restore, old tracker, other device. */
export default function DataTransfer({ style }: { style?: CSSProperties } = {}) {
  const { t, profile, history, deck } = useApp();
  const file = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [qrOpen, setQrOpen] = useState(false);

  const pick = () => { if (file.current) { file.current.value = ""; file.current.click(); } };
  const legacy = () => {
    // Same origin as the old page: take its data straight from localStorage, no file needed.
    try {
      const raw = localStorage.getItem(LEGACY_KEY);
      const data = raw ? importLegacyTracker(JSON.parse(raw)) : null;
      if (data) return setResult({ ok: true, data });
    } catch { /* fall through to the file picker */ }
    pick();
  };

  return (
    <section className="card dt" style={style}>
      <h2>{t.t("dt.title")}</h2>
      <p className="note">{t.t("dt.lead")}</p>
      <div className="dt-actions">
        <button type="button" className="pill is-primary" data-testid="export" onClick={() => download(profile, history, deck)}>{t.t("dt.download")}</button>
        <button type="button" className="pill" onClick={pick}>{t.t("dt.upload")}</button>
        <button type="button" className="pill" onClick={() => setQrOpen(true)}>{t.t("dt.device")}</button>
        <button type="button" className="pill" onClick={legacy}>{t.t("dt.legacy")}</button>
      </div>
      <input ref={file} type="file" accept=".json,application/json" hidden data-testid="import-file"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) f.text().then((s) => setResult(parseImport(s)), () => setResult({ ok: false, error: "read" }));
        }} />
      <ImportSheet result={result} onClose={() => setResult(null)} />
      <QrSheet open={qrOpen} onClose={() => setQrOpen(false)} />
    </section>
  );
}

/** Opened from a QR code: `#import=…` → «Импортировать данные?». Mount once, anywhere inside AppContext. */
export function ImportLink() {
  const [result, setResult] = useState<ImportResult | null>(null);
  useEffect(() => {
    const check = () => {
      const p = sharePayload(location.hash);
      if (p) void decodeShare(p).then(setResult);
    };
    check();
    addEventListener("hashchange", check);
    return () => removeEventListener("hashchange", check);
  }, []);
  const close = useCallback(() => {
    setResult(null);
    // drop the data from the address bar and go to the default screen
    history.replaceState(null, "", `${location.pathname}${location.search}#today`);
    dispatchEvent(new HashChangeEvent("hashchange"));
  }, []);
  return <ImportSheet result={result} onClose={close} />;
}
