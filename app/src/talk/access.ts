// The AI conversation partner (P3-1): the little the main bundle needs to know. The screen, its texts,
// styles and both clients are in lazy chunks. The free writing check (writing/proxy.ts) uses the same switch.
import { hasSession, SUPABASE_KEY, SUPABASE_URL, SYNC_ENABLED } from "../sync/config";
import { KEYS } from "../storage";

const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };

/** For the owner: try the server in one browser before it is switched on for everyone (supabase/AI.md). */
export const TALK_PREVIEW_KEY = "english-daily:talk-server";
/** Our server answers: VITE_TALK_SERVER=1 in the build, once the function and its key are in place. */
export const serverOn = () => SYNC_ENABLED && (env.VITE_TALK_SERVER === "1" || get(TALK_PREVIEW_KEY) === "1");
export const TALK_URL = `${SUPABASE_URL}/functions/v1/talk`;
export { hasSession, SUPABASE_KEY };

export const hasOwnKey = () => !!get(KEYS.claudeKey);
/** Whether speaking tasks offer the conversation: no link that would only lead to «not available». */
export const talkOffered = () => serverOn() || hasOwnKey();
