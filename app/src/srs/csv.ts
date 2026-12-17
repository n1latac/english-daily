// Export for Anki: «phrase;translation;tags», with the header lines Anki 2.1.55+ reads on import.
import type { Card } from "./types";

const field = (s: string) => (/[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** Tags as Anki wants them: one word each, space separated. The deck tag comes first. */
export function ankiTags(c: Card, extra = "english-daily"): string {
  return [extra, ...c.tags].filter(Boolean).map((t) => t.replace(/\s+/g, "_")).join(" ");
}

export function toAnkiCsv(cards: Card[]): string {
  const head = ["#separator:Semicolon", "#html:false", "#columns:Front;Back;Tags", "#tags column:3"];
  const rows = cards.map((c) => [c.front, c.back, ankiTags(c)].map(field).join(";"));
  return [...head, ...rows].join("\n") + "\n";
}

export function csvFileName(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `english-daily-phrases-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}.csv`;
}
