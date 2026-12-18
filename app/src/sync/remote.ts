// The server side of sync: rows ↔ the four Supabase tables. Row level security limits every
// query to the signed-in user's rows; user_id is still sent so the policy's check can pass.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Row, Table } from "./rows";

export interface Remote {
  user(): Promise<{ id: string; email?: string } | null>;
  /** Rows written after `since` (server time); everything when it is "". */
  pull(since: string): Promise<Row[]>;
  push(rows: Row[], user: string): Promise<void>;
}

const TABLES: Table[] = ["profiles", "days", "cards", "app_state"];
const ID: Record<Table, string> = { profiles: "", days: "day", cards: "card_id", app_state: "key" };
const PK: Record<Table, string> = { profiles: "user_id", days: "user_id,day", cards: "user_id,card_id", app_state: "user_id,key" };
const PAGE = 1000;
/** Rows committed a moment after a pull may carry a slightly older server_at: ask a bit back. */
const MARGIN_MS = 120_000;

export function supabaseRemote(sb: SupabaseClient): Remote {
  return {
    async user() {
      const { data } = await sb.auth.getSession();
      const u = data.session?.user;
      return u ? { id: u.id, email: u.email } : null;
    },
    async pull(since) {
      const after = since ? new Date(Date.parse(since) - MARGIN_MS).toISOString() : "";
      const out: Row[] = [];
      for (const table of TABLES) {
        for (let from = 0; ; from += PAGE) {
          let q = sb.from(table).select("*").order("server_at").range(from, from + PAGE - 1);
          if (after) q = q.gt("server_at", after);
          const { data, error } = await q;
          if (error) throw error;
          for (const r of data ?? []) {
            out.push({
              table, id: table === "profiles" ? "me" : String(r[ID[table]]), data: r.data ?? {},
              updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : "", serverAt: r.server_at ? new Date(r.server_at).toISOString() : undefined,
              ...(table === "cards" && r.deleted ? { deleted: true } : {}),
            });
          }
          if (!data || data.length < PAGE) break;
        }
      }
      return out;
    },
    async push(rows, user) {
      for (const table of TABLES) {
        const list = rows.filter((r) => r.table === table).map((r) => ({
          user_id: user, data: r.data, updated_at: r.updatedAt || new Date().toISOString(),
          ...(table === "profiles" ? {} : { [ID[table]]: r.id }),
          ...(table === "cards" ? { deleted: !!r.deleted } : {}),
        }));
        for (let i = 0; i < list.length; i += 500) {
          const { error } = await sb.from(table).upsert(list.slice(i, i + 500), { onConflict: PK[table] });
          if (error) throw error;
        }
      }
    },
  };
}
