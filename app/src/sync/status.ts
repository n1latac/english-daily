// Sync status for the indicator: a tiny store in the main bundle, filled by the lazy engine.
import { useSyncExternalStore } from "react";

export type SyncState = "off" | "syncing" | "synced" | "offline" | "error";
export interface SyncStatus { state: SyncState; email?: string; at?: string; error?: string }

let status: SyncStatus = { state: "off" };
const subs = new Set<() => void>();

export const getSyncStatus = () => status;
export function setSyncStatus(next: Partial<SyncStatus> & { state: SyncState }) {
  status = { ...status, ...next };
  subs.forEach((f) => f());
}
export function resetSyncStatus() { status = { state: "off" }; subs.forEach((f) => f()); }
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useSyncStatus = () => useSyncExternalStore(subscribe, getSyncStatus, getSyncStatus);
