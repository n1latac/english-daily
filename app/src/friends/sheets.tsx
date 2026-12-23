// The three sheets of the friends screen: an invite link, a new group, and what can be done about a person.
import { useEffect, useRef, useState } from "react";
import Sheet from "../components/Sheet";
import { addDays, mondayOf } from "../engine";
import type { DateKey } from "../types";
import { api, type Fail } from "./api";
import { canShare, copyText, shareLink } from "./copy";
import { act, linkFor, makeLink, useLive } from "./live";
import { failText, goodName, NameField, reasonOf, Sure, tidy, v } from "./parts";
import type { FrT } from "./strings";

export const inviteUrl = (token: string) => `${location.origin}${import.meta.env.BASE_URL}#/i/${token}`;

/** `group` null: be my friend. The link is made when the sheet opens, and shown again while it works. */
export function InviteSheet({ t, open, group, date, onClose, notify }: {
  t: FrT; open: boolean; group: { id: string; name: string } | null; date(iso: string): string; onClose(): void; notify(s: string): void;
}) {
  const live = useLive();
  const id = group?.id ?? null;
  const link = linkFor(live, id);
  // made on another device: its text is known only there
  const other = !link && !!live.data?.invites.some((i) => i.group === id);
  const [fail, setFail] = useState<Fail | null>(null);
  const [busy, setBusy] = useState(false);
  const making = useRef(false);
  const field = useRef<HTMLInputElement>(null);

  const make = async () => {
    if (making.current) return;
    making.current = true; setBusy(true); setFail(null);
    try { await makeLink(id); } catch (e) { setFail(reasonOf(e)); } finally { making.current = false; setBusy(false); }
  };
  const [closing, setClosing] = useState(false);
  /** Copying was refused: the link is selected, to be copied by hand. */
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    if (!open) { setFail(null); setClosing(false); setStuck(false); return; }
    if (!link && !other && !closing) void make();
  }, [open, id]); // eslint-disable-line react-hooks/exhaustive-deps

  const url = link ? inviteUrl(link.token) : "";
  const copy = async () => {
    const ok = await copyText(url);
    setStuck(!ok);
    if (ok) notify(t("inv.copied"));
    else { field.current?.focus(); field.current?.setSelectionRange(0, url.length); }
  };
  const share = canShare();
  const revoke = async () => {
    setClosing(true); setBusy(true);
    try { await act(() => api.revoke(id)); notify(t("inv.revoked")); onClose(); } catch (e) { setFail(reasonOf(e)); setClosing(false); } finally { setBusy(false); }
  };
  return (
    <Sheet open={open} onClose={onClose} title={group ? t("inv.group", { name: group.name }) : t("inv.title")} sub={t("inv.sub")} closeLabel={t("close")}>
      <div className="fr-inv" data-testid="fr-invite">
        {fail && <p className="fr-err" role="alert">{failText(t, fail)}</p>}
        {link && !closing ? (
          <>
            <label className="fr-field"><span>{t("inv.link")}</span>
              <input ref={field} readOnly value={url} data-testid="fr-link" onFocus={(e) => e.currentTarget.select()} />
            </label>
            <div className="fr-two">
              {share && <button type="button" className="pill is-primary" data-testid="fr-share" onClick={() => void shareLink(t("inv.text"), url).then((ok) => { if (!ok) void copy(); })}>{t("inv.share")}</button>}
              <button type="button" className={`pill${share ? "" : " is-primary"}`} data-testid="fr-copy" onClick={() => void copy()}>{t("inv.copy")}</button>
            </div>
            {stuck && <p className="fr-err" role="alert">{t("inv.byHand")}</p>}
            <p className="note">{t(group ? "inv.tillGroup" : "inv.till", { date: date(link.expires), n: 10 })}</p>
            <button type="button" className="link" data-testid="fr-revoke" disabled={busy} onClick={() => void revoke()}>{t("inv.revoke")}</button>
          </>
        ) : other && !busy ? (
          <>
            <p className="note">{t("inv.other")}</p>
            <button type="button" className="pill is-primary" data-testid="fr-new-link" onClick={() => void make()}>{t("inv.new")}</button>
          </>
        ) : fail ? <button type="button" className="pill" onClick={() => void make()}>{t("retry")}</button>
          : <p className="note" role="status">{t("inv.wait")}</p>}
      </div>
    </Sheet>
  );
}

export function GroupSheet({ t, open, today, onClose, onMade }: { t: FrT; open: boolean; today: DateKey; onClose(): void; onMade(id: string, name: string): void }) {
  const [name, setName] = useState(t("g.nameDef"));
  const [monday, setMonday] = useState(false);
  const [bad, setBad] = useState(false);
  const [fail, setFail] = useState<Fail | null>(null);
  const [busy, setBusy] = useState(false);
  const next = addDays(mondayOf(today), 7);
  useEffect(() => { if (open) { setName(t("g.nameDef")); setMonday(false); setBad(false); setFail(null); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const make = async () => {
    if (!goodName(name, 40)) { setBad(true); return; }
    setBusy(true); setFail(null);
    try {
      const clean = tidy(name);
      onMade(await act(() => api.createGroup(clean, monday ? next : today)), clean);
    } catch (e) { setFail(reasonOf(e)); } finally { setBusy(false); }
  };
  return (
    <Sheet open={open} onClose={onClose} title={t("g.sheet")} sub={t("g.sheetSub")} closeLabel={t("close")}>
      <form className="fr-inv" onSubmit={(e) => { e.preventDefault(); if (!busy) void make(); }}>
        <NameField t={t} id="fr-group-name" label={t("g.name")} value={name} max={40} error={bad} onChange={(x) => { setName(x); setBad(false); }} />
        <div className="fr-field"><span id="fr-start">{t("g.start")}</span>
          <div className="seg-ctl fit" role="group" aria-labelledby="fr-start" style={v({ "--at": monday ? 1 : 0, "--n": 2 })}>
            <button type="button" aria-pressed={!monday} onClick={() => setMonday(false)}>{t("g.startToday")}</button>
            <button type="button" aria-pressed={monday} onClick={() => setMonday(true)}>{t("g.startMon")}</button>
          </div>
        </div>
        {fail && <p className="fr-err" role="alert">{failText(t, fail)}</p>}
        <button type="submit" className="pill is-primary fr-wide" data-testid="fr-group-make" aria-busy={busy || undefined} disabled={busy}>{t("g.create")}</button>
      </form>
    </Sheet>
  );
}

export interface Person { id: string; name: string; friend: boolean; /** the learner's own group this row is in */ group: string | null }
/** Remove, take out of my group, block: each with one question. */
export function PersonSheet({ t, person, onClose, notify }: { t: FrT; person: Person | null; onClose(): void; notify(s: string): void }) {
  // the name stays while the sheet slides away
  const [shown, setShown] = useState(person);
  const [ask, setAsk] = useState<null | "remove" | "kick" | "block">(null);
  const [fail, setFail] = useState<Fail | null>(null);
  useEffect(() => { if (person) { setShown(person); setAsk(null); setFail(null); } }, [person]);
  const p = person ?? shown;
  if (!p) return null;
  const run = async (fn: () => Promise<unknown>, said: string) => {
    try { await act(fn); notify(said); onClose(); } catch (e) { setFail(reasonOf(e)); }
  };
  const vars = { name: p.name };
  return (
    <Sheet open={!!person} onClose={onClose} title={p.name} closeLabel={t("close")}>
      <div className="fr-acts" data-testid="fr-person">
        {fail && <p className="fr-err" role="alert">{failText(t, fail)}</p>}
        {ask === null && (
          <>
            {p.group && <button type="button" className="fr-act" data-testid="fr-kick" onClick={() => setAsk("kick")}>{t("g.kick")}</button>}
            {p.friend && <button type="button" className="fr-act" data-testid="fr-remove" onClick={() => setAsk("remove")}>{t("remove")}</button>}
            <button type="button" className="fr-act" data-testid="fr-block" onClick={() => setAsk("block")}>{t("block")}</button>
          </>
        )}
        {ask === "remove" && <Sure t={t} text={t("removeSure", vars)} yes={t("remove")} onNo={() => setAsk(null)} onYes={() => run(() => api.remove(p.id), t("removed"))} />}
        {ask === "kick" && <Sure t={t} text={t("g.kickSure", vars)} yes={t("g.kick")} onNo={() => setAsk(null)} onYes={() => run(() => api.removeMember(p.group!, p.id), t("g.kicked"))} />}
        {ask === "block" && <Sure t={t} text={t("blockSure", vars)} yes={t("block")} onNo={() => setAsk(null)} onYes={() => run(() => api.block(p.id), t("blocked"))} />}
      </div>
    </Sheet>
  );
}
