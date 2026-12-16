// Screen reader announcements. One polite live region that lives outside React and stays in the
// page: a region rendered together with its text is often not read, and remounting screens would
// drop it. Calls within the same moment are joined ("Done: Podcast. Day complete."), later ones replace.

let region: HTMLElement | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let pending: string[] = [];

export function announce(text: string) {
  if (typeof document === "undefined") return;
  if (!region || !region.isConnected) {
    region = document.createElement("div");
    region.className = "sr";
    region.setAttribute("role", "status");
    region.setAttribute("aria-live", "polite");
    region.setAttribute("aria-atomic", "true");
    document.body.appendChild(region);
  }
  const el = region;
  // clear first, then set on the next tick: the same message twice in a row is read again
  el.textContent = "";
  pending.push(text);
  clearTimeout(timer);
  timer = setTimeout(() => { el.textContent = pending.join(" "); pending = []; }, 60);
}
