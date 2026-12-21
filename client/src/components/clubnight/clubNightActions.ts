/**
 * Club Night writes, built only from existing services: the wizard's
 * createTournament + ORGANIZER official, the registration RPCs for pairing
 * and the waitlist, and the Participants tab's draw path (createTournamentMatches,
 * walkovers for byes). Pure logic lives in lib/clubNight.ts.
 */
import { tournamentService } from "@/services/tournamentService";
import {
  fetchOrganiserRegistration,
  fetchRegistrationEntries,
  isRegistrationFlagOn,
  organiserRemoveEntry,
  organiserSaveEntry,
  promoteFromWaitlist,
} from "@/services/tournament/registrationEntries";
import { byeWalkoverSide } from "@/lib/slotLabel";
import {
  categoryState,
  clubNightDrawRows,
  clubNightTournamentRow,
  entriesByCategory,
  isNotAvailableYet,
  type ClubNightEntry,
  type ClubNightForm,
  type Rng,
  type SoloPair,
} from "@/lib/clubNight";
import type { RegistrationTournament } from "@/types/registration";
import type { TournamentInsert } from "@/types/tournament";

/** Creates tonight's Club Night; returns its id. Works before the club_night column exists (the flag is then left off). */
export async function createClubNight(form: ClubNightForm, ctx: { userId: string; isAdmin: boolean }): Promise<{ id: string; flagged: boolean }> {
  const row = clubNightTournamentRow(form, ctx);
  let created;
  let flagged = true;
  try {
    created = await tournamentService.createTournament(row as unknown as TournamentInsert);
  } catch (err) {
    if (!isNotAvailableYet(err as { code?: string; message?: string })) throw err;
    const { club_night: _notYet, ...withoutFlag } = row;
    created = await tournamentService.createTournament(withoutFlag as unknown as TournamentInsert);
    flagged = false;
  }
  try {
    // Same as the wizard: the creator is listed as an Organizer.
    await tournamentService.assignTournamentOfficial({ tournament_id: created.id, user_id: ctx.userId, role: "ORGANIZER", assigned_by: ctx.userId });
  } catch {
    // The creator manages it anyway (created_by).
  }
  return { id: created.id, flagged };
}

/** Entries with names: the registration read when in-app entries are on, else the plain participant rows. */
export async function fetchClubNightEntries(t: RegistrationTournament): Promise<ClubNightEntry[]> {
  if (isRegistrationFlagOn(t)) return (await fetchRegistrationEntries(t)) as ClubNightEntry[];
  return (await tournamentService.fetchTournamentParticipants(t.id)) as unknown as ClubNightEntry[];
}

/** Categories that already have draw matches (plain array for the persisted cache). */
export async function fetchDrawnCategories(tournamentId: string): Promise<string[]> {
  const rows = await tournamentService.fetchTournamentMatchCodes(tournamentId);
  return [...new Set(rows.map((r) => r.category).filter(Boolean))];
}

/**
 * Saves the confirmed pairs: the first player's entry gets the partner (both
 * are told by the registration notice), then the partner's own solo entry is
 * merged away. Returns how many pairs were saved, the pairs that were refused,
 * and partners whose old solo entry could not be removed (they'd show twice;
 * the organiser is told to remove it in the Manager).
 */
export async function savePairs(
  tournamentId: string,
  category: string,
  pairs: SoloPair<ClubNightEntry>[],
): Promise<{ saved: number; refused: string[]; duplicates: string[] }> {
  let saved = 0;
  const refused: string[] = [];
  const duplicates: string[] = [];
  for (const { a, b } of pairs) {
    if (!a.player_id || !b.player_id) continue;
    const res = await organiserSaveEntry({ tournamentId, category, participantId: a.id, playerId: a.player_id, partnerId: b.player_id });
    if (res?.status !== "saved") {
      refused.push(`${a.player?.full_name ?? "A player"} & ${b.player?.full_name ?? "a player"}`);
      continue;
    }
    saved++;
    // No separate notice: the partner was just told about the new pair.
    try {
      await tournamentService.deleteTournamentParticipant(b.id);
    } catch (err) {
      console.error("Club Night: partner's solo entry not removed", err);
      duplicates.push(b.player?.full_name ?? "A player");
    }
  }
  return { saved, refused, duplicates };
}

/** Takes a solo player out of a doubles category (they're told). */
export const removeClubNightEntry = (entryId: string) => organiserRemoveEntry(entryId);

/** "Approve pending entries": everyone on a waitlist moves into the draw. Returns how many moved. */
export async function admitWaitlist(t: RegistrationTournament): Promise<number> {
  if (!isRegistrationFlagOn(t)) return 0;
  const { waitlist } = await fetchOrganiserRegistration(t);
  const cats = [...new Set(waitlist.map((w) => w.category))];
  let moved = 0;
  for (const c of cats) moved += (await promoteFromWaitlist(t.id, c))?.moved_up ?? 0;
  return moved;
}

export interface DrawResult {
  drawn: { category: string; entries: number }[];
  matches: number;
  byes: number;
  /** Set when going live failed (the draw is saved either way). */
  liveError: string | null;
  live: boolean;
}

/**
 * Random knockout draw for every category that is ready and has no draw yet,
 * then Live (the server's go-live check needs the draw first).
 */
export async function makeClubNightDraw(
  t: RegistrationTournament & { id: string; status?: string | null },
  entries: readonly ClubNightEntry[],
  categories: readonly string[],
  rng?: Rng,
): Promise<DrawResult> {
  // Never draw over a category someone drew in the meantime.
  const drawnNow = await fetchDrawnCategories(t.id);
  const byCat = entriesByCategory(entries, categories);
  const toDraw = categories.filter((c) => categoryState(byCat[c] ?? [], drawnNow.includes(c)).kind === "ready");
  const rows = toDraw.flatMap((c) => clubNightDrawRows(byCat[c] ?? [], c, t.id, rng));
  if (rows.length === 0) throw new Error("No category is ready for a draw yet.");

  const inserted = await tournamentService.createTournamentMatches(rows as unknown as Parameters<typeof tournamentService.createTournamentMatches>[0]);
  // A player drawn against a bye goes through at once (as in the Participants tab).
  let byes = 0;
  for (const row of inserted ?? []) {
    const side = byeWalkoverSide(row);
    if (!side) continue;
    await tournamentService.recordTournamentWalkover({ p_match_id: row.id, p_winner_side: side, p_umpire_id: null });
    byes++;
  }

  let liveError: string | null = null;
  let live = t.status === "active";
  if (!live) {
    try {
      await tournamentService.transitionTournamentLifecycle(t.id, "start_play");
      live = true;
    } catch (err) {
      liveError = goLiveMessage(err);
    }
  }
  return { drawn: toDraw.map((c) => ({ category: c, entries: byCat[c]?.length ?? 0 })), matches: rows.length, byes, liveError, live };
}

/** Readable reason the server refused to go live. */
export function goLiveMessage(err: unknown): string {
  const msg = (err as { message?: string })?.message ?? "Couldn't go live";
  return msg.replace(/^.*?(tournament_not_ready:|Cannot start_play tournament:)\s*/i, "") || msg;
}

export async function goLive(tournamentId: string): Promise<void> {
  await tournamentService.transitionTournamentLifecycle(tournamentId, "start_play");
}
