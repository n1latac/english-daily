// Inline SVG icons (no icon font, no library). Stroke uses currentColor.
const P = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round" } as const;

export type IconName = "today" | "calendar" | "stats" | "plan" | "theme" | "talk" | "left" | "right" | "down" | "play" | "pause" | "out" | "settings" | "edit" | "check" | "swap" | "close" | "plus" | "freeze" | "phrases" | "sound" | "search" | "download" | "trash";

export default function Icon({ name, className }: { name: IconName; className?: string }) {
  const c = { className, "aria-hidden": true as const };
  switch (name) {
    case "today": return <svg viewBox="0 0 26 26" {...c}><g {...P} strokeWidth="2"><circle cx="7" cy="7" r="3" /><circle cx="7" cy="19" r="3" fill="currentColor" /><path d="M13 7h9M13 19h7" /></g></svg>;
    case "calendar": return <svg viewBox="0 0 26 26" {...c}><g {...P} strokeWidth="2"><path d="M4 7h18M4 13h18M4 19h11" /><circle cx="20" cy="19" r="2.5" fill="currentColor" /></g></svg>;
    case "stats": return <svg viewBox="0 0 26 26" {...c}><g {...P} strokeWidth="2"><path d="M5 21V13M11 21V6M17 21v-9M23 21H3" /><circle cx="17" cy="8" r="2.5" fill="currentColor" /></g></svg>;
    case "plan": return <svg viewBox="0 0 26 26" {...c}><g {...P} strokeWidth="2"><path d="M7 4v18" /><circle cx="7" cy="5" r="2.5" fill="currentColor" /><circle cx="7" cy="13" r="2.5" /><circle cx="7" cy="21" r="2.5" /><path d="M13 5h9M13 13h7M13 21h5" /></g></svg>;
    case "talk": return <svg viewBox="0 0 18 18" {...c}><path d="M4 2.5v4c0 4 10 1.5 10 5.5v3.5" {...P} strokeWidth="2" /><g fill="currentColor"><circle cx="4" cy="3.5" r="2.2" /><circle cx="14" cy="14.5" r="2.2" /></g></svg>;
    case "theme": return <svg viewBox="0 0 24 24" {...c}><g fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="8" /><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" /></g></svg>;
    case "left": return <svg viewBox="0 0 16 16" {...c}><path d="M10 3 5 8l5 5" {...P} strokeWidth="2.2" /></svg>;
    case "right": return <svg viewBox="0 0 16 16" {...c}><path d="m6 3 5 5-5 5" {...P} strokeWidth="2.2" /></svg>;
    case "down": return <svg viewBox="0 0 18 18" {...c}><path d="m4 7 5 5 5-5" {...P} strokeWidth="2" /></svg>;
    case "play": return <svg viewBox="0 0 12 12" {...c}><path d="M3 1.5v9l7-4.5z" fill="currentColor" /></svg>;
    case "pause": return <svg viewBox="0 0 12 12" {...c}><path d="M3 1.5h2v9H3zM7 1.5h2v9H7z" fill="currentColor" /></svg>;
    case "settings": return <svg viewBox="0 0 26 26" {...c}><g {...P} strokeWidth="2"><path d="M4 8h18M4 18h18" /><circle cx="9" cy="8" r="3" fill="var(--c-bg)" /><circle cx="17" cy="18" r="3" fill="var(--c-bg)" /></g></svg>;
    case "edit": return <svg viewBox="0 0 16 16" {...c}><path d="M3 13h3l7-7-3-3-7 7z" {...P} strokeWidth="1.8" /></svg>;
    case "check": return <svg viewBox="0 0 16 16" {...c}><path d="m3 8.5 3.2 3L13 4.5" {...P} strokeWidth="2" /></svg>;
    case "swap": return <svg viewBox="0 0 18 18" {...c}><path d="M3 6h11l-3-3M15 12H4l3 3" {...P} strokeWidth="1.8" /></svg>;
    case "close": return <svg viewBox="0 0 18 18" {...c}><path d="m4.5 4.5 9 9m0-9-9 9" {...P} strokeWidth="1.8" /></svg>;
    case "phrases": return <svg viewBox="0 0 26 26" {...c}><g {...P} strokeWidth="2"><rect x="4" y="7" width="15" height="14" rx="3" /><path d="M8 4h11a3 3 0 0 1 3 3v10" /><path d="M8 12h7M8 16h4" /></g></svg>;
    case "sound": return <svg viewBox="0 0 18 18" {...c}><g {...P} strokeWidth="1.8"><path d="M3 7v4h3l4 3V4L6 7z" fill="currentColor" /><path d="M12.5 6.5a3.5 3.5 0 0 1 0 5M14.5 4.5a6.4 6.4 0 0 1 0 9" /></g></svg>;
    case "search": return <svg viewBox="0 0 18 18" {...c}><g {...P} strokeWidth="1.8"><circle cx="8" cy="8" r="5" /><path d="m12 12 3.5 3.5" /></g></svg>;
    case "download": return <svg viewBox="0 0 16 16" {...c}><path d="M8 2v8M4.5 7 8 10.5 11.5 7M3 13.5h10" {...P} strokeWidth="1.8" /></svg>;
    case "trash": return <svg viewBox="0 0 16 16" {...c}><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" {...P} strokeWidth="1.6" /></svg>;
    case "plus": return <svg viewBox="0 0 16 16" {...c}><path d="M8 3v10M3 8h10" {...P} strokeWidth="2" /></svg>;
    case "freeze": return <svg viewBox="0 0 16 16" {...c}><path d="M8 1.5v13M2.4 4.75l11.2 6.5M2.4 11.25l11.2-6.5M6.2 2.6 8 4.2l1.8-1.6M6.2 13.4 8 11.8l1.8 1.6" {...P} strokeWidth="1.6" /></svg>;
    case "out": return <svg viewBox="0 0 14 14" {...c}><path d="M5 2h7v7M12 2 3 11" {...P} strokeWidth="1.8" /></svg>;
  }
}
