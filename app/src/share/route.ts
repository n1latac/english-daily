// `#/p/<payload>`: a progress snapshot opened from a link. The page is its own chunk.
import { useEffect, useState } from "react";
import { snapshotPayload } from "./snapshot";

type PageModule = typeof import("./ProgressPage");
export let pageMod: PageModule | null = null;
let pageChunk: Promise<PageModule> | undefined;
export const loadPage = () => (pageChunk ??= import("./ProgressPage").then((m) => (pageMod = m)));
// opened right at a snapshot: start fetching before React mounts
if (typeof location !== "undefined" && snapshotPayload(location.hash)) void loadPage();

/** The snapshot payload in the address bar, or null; the page chunk is ready when it is not null. */
export function useSnapshotRoute(): { payload: string | null; ready: boolean } {
  const [payload, setPayload] = useState(() => (typeof location === "undefined" ? null : snapshotPayload(location.hash)));
  const [, loaded] = useState(0);
  useEffect(() => {
    const on = () => setPayload(snapshotPayload(location.hash));
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  useEffect(() => { if (payload && !pageMod) loadPage().then(() => loaded((n) => n + 1)); }, [payload]);
  return { payload, ready: !!pageMod };
}
