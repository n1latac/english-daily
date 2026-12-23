// Copying and sending a link. Safari allows both only straight from a tap: nothing here may wait for the
// network first (the link is made when the sheet opens, long before the tap).

function byCommand(text: string): boolean {
  const el = document.createElement("textarea");
  el.value = text;
  el.readOnly = true; // no keyboard on a phone
  el.style.cssText = "position:fixed;top:0;opacity:0;font-size:16px";
  // inside the open sheet, or its focus trap takes the focus back
  (document.activeElement?.closest("[role=dialog]") ?? document.body).append(el);
  const was = document.activeElement as HTMLElement | null;
  el.focus({ preventScroll: true });
  el.setSelectionRange(0, text.length); // iOS ignores select()
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { /* refused */ }
  el.remove();
  was?.focus({ preventScroll: true });
  return ok;
}

/** Answers whether the text really is in the clipboard. */
export async function copyText(text: string): Promise<boolean> {
  // no clipboard at all (an old or a chat's built-in browser): still inside the tap, so the command may work
  if (!navigator.clipboard?.writeText) return byCommand(text);
  try { await navigator.clipboard.writeText(text); return true; } catch { return byCommand(text); }
}

export const canShare = () => typeof navigator !== "undefined" && "share" in navigator;
/** The system's share sheet. False only when it could not open; closing it is fine. */
export async function shareLink(text: string, url: string): Promise<boolean> {
  try { await navigator.share({ text, url }); return true; }
  catch (e) { return ["AbortError", "InvalidStateError"].includes((e as Error)?.name); }
}

const LINK = /#\/i\/([\w-]{16,64})(?![\w-])/;
/** The invite in a pasted text (a whole message with the link in it is fine), as an address of this app. */
export const pastedInvite = (text: string): string | null => { const m = LINK.exec(text); return m && `#/i/${m[1]}`; };
