import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

/**
 * Private notes on other players (migration 20261222160000). One note per
 * (author, player), up to 1000 characters, readable only by its author: the
 * table's only policy is "the author is me" (is_my_player_id), with no admin
 * read. The author id is the member's player id (useNavigationAuth().myPlayerId).
 *
 * The table is newer than the generated types, so it is read untyped. Before
 * the migration is applied PostgREST answers PGRST205 / 42P01 and the readers
 * report `available: false`; the UI then hides notes instead of failing.
 */

export const NOTE_MAX_LENGTH = 1000;

export interface PlayerNote {
  player_id: string;
  body: string;
  created_at: string;
  updated_at: string;
}

export interface NotesState {
  /** false until the migration is applied: hide the feature. */
  available: boolean;
  notes: PlayerNote[];
}

type DbError = { message: string; code?: string } | null;

/** PostgREST / Postgres codes for "this table, function or column isn't there yet". */
const NOT_APPLIED_CODES = new Set(["PGRST202", "PGRST205", "42P01", "42883", "42703"]);

export function isNotAppliedYet(error: DbError | undefined): boolean {
  return !!error?.code && NOT_APPLIED_CODES.has(error.code);
}

const db = supabase as unknown as SupabaseClient;
const NOTE_COLUMNS = "player_id, body, created_at, updated_at";

/** A player's profile with the note editor open (`?note=edit`), for "Edit" links. */
export function privateNoteEditPath(playerId: string): string {
  return `/player/${playerId}?note=edit`;
}

/** Line endings unified and surrounding blank space dropped; "" means "no note". */
export function normaliseNoteBody(text: string): string {
  return text.replace(/\r\n?/g, "\n").trim();
}

/** Why a note can't be saved, or null when it can. */
export function noteProblem(text: string): string | null {
  const body = normaliseNoteBody(text);
  if (body.length > NOTE_MAX_LENGTH) return `Keep it under ${NOTE_MAX_LENGTH} characters (${body.length} now).`;
  return null;
}

/** My notes on these players (any I haven't written are simply missing). */
export async function fetchMyNotes(authorId: string, playerIds: string[]): Promise<NotesState> {
  const ids = Array.from(new Set(playerIds.filter((id) => !!id && id !== authorId)));
  if (!authorId || ids.length === 0) return { available: true, notes: [] };
  const { data, error } = await db
    .from("private_player_notes")
    .select(NOTE_COLUMNS)
    .eq("author_id", authorId)
    .in("player_id", ids);
  if (error) {
    if (isNotAppliedYet(error)) return { available: false, notes: [] };
    throw new Error(error.message);
  }
  return { available: true, notes: (data ?? []) as PlayerNote[] };
}

/** Every note I've written (for "Download my data"). */
export async function fetchAllMyNotes(authorId: string): Promise<NotesState> {
  const { data, error } = await db
    .from("private_player_notes")
    .select(NOTE_COLUMNS)
    .eq("author_id", authorId)
    .order("updated_at", { ascending: false });
  if (error) {
    if (isNotAppliedYet(error)) return { available: false, notes: [] };
    throw new Error(error.message);
  }
  return { available: true, notes: (data ?? []) as PlayerNote[] };
}

/**
 * Saves my note on a player; an empty note deletes it. Returns the saved
 * note, or null when it was deleted.
 */
export async function saveMyNote(authorId: string, playerId: string, text: string): Promise<PlayerNote | null> {
  if (!authorId || !playerId || authorId === playerId) throw new Error("You can only keep notes on other players.");
  const problem = noteProblem(text);
  if (problem) throw new Error(problem);
  const body = normaliseNoteBody(text);

  if (!body) {
    const { error } = await db.from("private_player_notes").delete().eq("author_id", authorId).eq("player_id", playerId);
    if (error) throw new Error(error.message);
    return null;
  }

  const { data, error } = await db
    .from("private_player_notes")
    .upsert({ author_id: authorId, player_id: playerId, body }, { onConflict: "author_id,player_id" })
    .select(NOTE_COLUMNS)
    .single();
  if (error) throw new Error(error.message);
  return data as PlayerNote;
}
