// Reminders without a server (P2-1). Shared by the page and the service worker (sw.ts),
// so this file imports nothing: the worker is bundled on its own.
//
// What really works without a server:
// - an .ics event that repeats on the plan days (any calendar, any device);
// - periodic background sync (Chrome/Edge, installed app only): the browser wakes the
//   worker now and then, at times it chooses, and the worker shows a notification if
//   the reminder time has passed. Exact-time notifications need Web Push (P2-2).

/** What the page tells the worker; kept in Cache Storage, which both can read. */
export interface ReminderConfig {
  /** "HH:MM", local time. */
  time: string;
  /** Plan days, 0 = Sunday … 6 = Saturday. */
  days: number[];
  title: string;
  body: string;
  /** Where a tap on the notification leads. */
  url: string;
  /** Date key of the last day with something marked: no reminder that day. */
  done?: string;
  /** Date key of the last day a reminder was shown: one a day. */
  shown?: string;
}

export const REMINDER_TAG = "ed-reminder";
/** Cache Storage location of the config, relative to the worker's scope. */
export const CONFIG_CACHE = "ed-settings";
export const CONFIG_PATH = "__ed/reminder.json";

const pad = (n: number) => (n < 10 ? "0" : "") + n;
export const localKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** "19:05" → 1145, or null. */
export function parseTime(s: string): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(s);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Should the worker show the reminder now? Plan day, time passed, nothing marked, not shown yet today. */
export function shouldRemind(c: ReminderConfig, now: Date): boolean {
  const at = parseTime(c.time);
  if (at === null || !c.days.includes(now.getDay())) return false;
  const k = localKey(now);
  if (c.done === k || c.shown === k) return false;
  return now.getHours() * 60 + now.getMinutes() >= at;
}

// ---------- .ics ----------

const BYDAY = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

export interface IcsInput {
  uid: string;
  time: string;
  days: number[];
  minutes: number;
  /** First possible day, "YYYY-MM-DD". */
  from: string;
  summary: string;
  description: string;
  url: string;
  now: Date;
}

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** RFC 5545 line folding: at most 75 octets a line, continuation lines start with a space. */
function fold(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  for (const ch of line) {
    if (enc.encode(cur + ch).length > (out.length ? 74 : 75)) { out.push(cur); cur = ""; }
    cur += ch;
  }
  out.push(cur);
  return out.join("\r\n ");
}

/** A weekly repeating event on the plan days at the reminder time, with an alarm. Floating local time. */
export function buildIcs(x: IcsInput): string {
  const at = parseTime(x.time) ?? 19 * 60;
  const days = [...new Set(x.days)].filter((d) => d >= 0 && d < 7).sort();
  const [y, m, d] = x.from.split("-").map(Number);
  const start = new Date(y, m - 1, d, Math.floor(at / 60), at % 60);
  // the first occurrence must itself match the rule
  for (let i = 0; i < 7 && days.length && !days.includes(start.getDay()); i++) start.setDate(start.getDate() + 1);
  const end = new Date(start.getTime() + Math.max(5, x.minutes) * 60_000);
  const local = (t: Date) => `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}T${pad(t.getHours())}${pad(t.getMinutes())}00`;
  const utc = x.now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//English Daily//Reminder//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${x.uid}@english-daily`,
    `DTSTAMP:${utc}`,
    `DTSTART:${local(start)}`,
    `DTEND:${local(end)}`,
    ...(days.length ? [`RRULE:FREQ=WEEKLY;BYDAY=${days.map((i) => BYDAY[i]).join(",")}`] : []),
    `SUMMARY:${esc(x.summary)}`,
    `DESCRIPTION:${esc(x.description)}`,
    `URL:${x.url}`,
    "TRANSP:TRANSPARENT",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${esc(x.summary)}`,
    "TRIGGER:PT0M",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}
