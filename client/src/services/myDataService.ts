import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { fetchMyPrivate } from "@/services/playerPrivateService";
import { saveTextFile } from "@/lib/savePdf";
import {
  buildMyDataExport,
  myDataFileName,
  myDataJson,
  type MyDataExport,
  type TableReader,
} from "@/lib/myDataExport";

// Some of the tables are newer than the generated types: read untyped.
const db = supabase as unknown as SupabaseClient;

/** One page of one table, with the member's own session (normal RLS). */
export const supabaseTableReader: TableReader = async (r) => {
  const base = db.from(r.table).select(r.columns);
  const filtered =
    r.filter.kind === "eq"
      ? base.eq(r.filter.column, r.filter.value)
      : r.filter.kind === "in"
        ? base.in(r.filter.column, r.filter.values)
        : base.or(r.filter.expression);
  const ordered = r.order ? filtered.order(r.order.column, { ascending: r.order.ascending }) : filtered;
  const { data, error } = await ordered.range(r.range[0], r.range[1]);
  return { data: (data as unknown[] | null) ?? null, error: error ? { message: error.message, code: error.code } : null };
};

/**
 * Builds the member's data file and saves it: a download on the website, the
 * share sheet in the app ("Save to Files", Drive, e-mail…). Resolves with the
 * file name and what was in it; rejects when the file couldn't be saved.
 */
export async function downloadMyData(ids: { authUserId: string; playerId: string }): Promise<{ fileName: string; data: MyDataExport }> {
  const now = new Date();
  const data = await buildMyDataExport({
    authUserId: ids.authUserId,
    playerId: ids.playerId,
    read: supabaseTableReader,
    fetchOwnPrivate: fetchMyPrivate,
    now,
  });
  const fileName = myDataFileName(now);
  await saveTextFile(myDataJson(data), fileName, "application/json", {
    share: true,
    title: "My IISc Badminton Club data",
    dialogTitle: "Save your data",
  });
  return { fileName, data };
}
