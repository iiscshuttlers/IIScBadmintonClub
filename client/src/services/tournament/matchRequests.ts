import { supabase } from "@/lib/supabase";

/**
 * Player requests on tournament matches, all through server functions
 * (migrations 20261215100000 / 110000 / 120000):
 *   - reschedule requests: player asks → partner and opponents approve →
 *     organisers / referees decide;
 *   - "report a wrong score" on finished matches;
 *   - "Watch" video links set by managers.
 *
 * The functions are newer than the generated types, so they're called
 * untyped. Until a migration is applied PostgREST answers PGRST202 ("no such
 * function"); readers then report `available: false` and the UI hides the
 * feature instead of failing.
 */

type RpcError = { message: string; code?: string };
const untyped = supabase as unknown as {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: RpcError | null }>;
};

/** PostgREST / Postgres codes for "this function isn't there yet". */
function isMissingFunction(error: RpcError | null): boolean {
  return !!error && (error.code === "PGRST202" || error.code === "42883");
}

async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await untyped.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

// ── Reschedule requests ────────────────────────────────────────────────────

export type RescheduleStatus =
  | "awaiting_players"
  | "awaiting_officials"
  | "approved"
  | "rejected"
  | "declined"
  | "cancelled"
  | "expired";

export const OPEN_RESCHEDULE: ReadonlySet<RescheduleStatus> = new Set(["awaiting_players", "awaiting_officials"]);

export interface RescheduleResponse {
  player_id: string;
  name: string | null;
  /** null = not answered yet. */
  approved: boolean | null;
  note: string | null;
  responded_at: string | null;
}

export interface RescheduleRequest {
  id: string;
  match_id: string;
  tournament_id: string;
  status: RescheduleStatus;
  requested_by: string;
  requester_name: string | null;
  original_at: string | null;
  original_court: string | null;
  proposed_at: string;
  reason: string;
  /** Sides nobody could be asked for (no app account). */
  not_asked: string[];
  decision_note: string | null;
  decided_at: string | null;
  created_at: string;
  responses: RescheduleResponse[];
  /** Officials' list only. */
  match_label?: string;
  match_code?: string | null;
}

export interface MatchRescheduleState {
  available: boolean;
  canDecide: boolean;
  requests: RescheduleRequest[];
}

export async function fetchMatchReschedule(matchId: string): Promise<MatchRescheduleState> {
  const { data, error } = await untyped.rpc("get_match_reschedule", { p_match_id: matchId });
  if (isMissingFunction(error)) return { available: false, canDecide: false, requests: [] };
  if (error) throw new Error(error.message);
  const d = (data ?? {}) as { can_decide?: boolean; requests?: RescheduleRequest[] };
  return { available: true, canDecide: !!d.can_decide, requests: Array.isArray(d.requests) ? d.requests : [] };
}

export async function fetchOpenReschedules(tournamentId: string): Promise<{ available: boolean; requests: RescheduleRequest[] }> {
  const { data, error } = await untyped.rpc("list_open_match_reschedules", { p_tournament_id: tournamentId });
  if (isMissingFunction(error)) return { available: false, requests: [] };
  if (error) throw new Error(error.message);
  return { available: true, requests: Array.isArray(data) ? (data as RescheduleRequest[]) : [] };
}

export function requestReschedule(matchId: string, playerId: string, proposedAtIso: string, reason: string) {
  return call<{ id: string; status: RescheduleStatus }>("request_match_reschedule", {
    p_match_id: matchId,
    p_player_id: playerId,
    p_proposed_at: proposedAtIso,
    p_reason: reason,
  });
}

export function respondReschedule(requestId: string, playerId: string, approve: boolean, note?: string) {
  return call<{ status: RescheduleStatus }>("respond_match_reschedule", {
    p_request_id: requestId,
    p_player_id: playerId,
    p_approve: approve,
    p_note: note?.trim() || null,
  });
}

export function decideReschedule(requestId: string, approve: boolean, note?: string, court?: string) {
  return call<{ status: RescheduleStatus }>("decide_match_reschedule", {
    p_request_id: requestId,
    p_approve: approve,
    p_note: note?.trim() || null,
    p_court: court?.trim() || null,
  });
}

export function cancelReschedule(requestId: string) {
  return call<void>("cancel_match_reschedule", { p_request_id: requestId });
}

// ── Score reports ─────────────────────────────────────────────────────────

export type ScoreReportStatus = "open" | "fixed" | "dismissed";

export interface ScoreReport {
  id: string;
  match_id: string;
  tournament_id: string;
  reported_by: string;
  reporter_name: string | null;
  score_seen: string | null;
  note: string;
  status: ScoreReportStatus;
  resolution_note: string | null;
  resolved_at: string | null;
  created_at: string;
  /** Officials' list only. */
  match_label?: string;
  match_code?: string | null;
  score_now?: string | null;
}

export interface MatchScoreReportsState {
  available: boolean;
  canResolve: boolean;
  reports: ScoreReport[];
}

export async function fetchMatchScoreReports(matchId: string): Promise<MatchScoreReportsState> {
  const { data, error } = await untyped.rpc("get_match_score_reports", { p_match_id: matchId });
  if (isMissingFunction(error)) return { available: false, canResolve: false, reports: [] };
  if (error) throw new Error(error.message);
  const d = (data ?? {}) as { can_resolve?: boolean; reports?: ScoreReport[] };
  return { available: true, canResolve: !!d.can_resolve, reports: Array.isArray(d.reports) ? d.reports : [] };
}

export async function fetchOpenScoreReports(tournamentId: string): Promise<{ available: boolean; reports: ScoreReport[] }> {
  const { data, error } = await untyped.rpc("list_open_score_reports", { p_tournament_id: tournamentId });
  if (isMissingFunction(error)) return { available: false, reports: [] };
  if (error) throw new Error(error.message);
  return { available: true, reports: Array.isArray(data) ? (data as ScoreReport[]) : [] };
}

export function reportMatchScore(matchId: string, playerId: string, note: string) {
  return call<{ reported: boolean; already?: boolean; id?: string }>("report_match_score", {
    p_match_id: matchId,
    p_player_id: playerId,
    p_note: note,
  });
}

export function resolveScoreReport(reportId: string, fixed: boolean, note?: string) {
  return call<void>("resolve_match_score_report", {
    p_report_id: reportId,
    p_fixed: fixed,
    p_note: note?.trim() || null,
  });
}

// ── Match videos ──────────────────────────────────────────────────────────

export function setMatchVideo(matchId: string, videoUrl: string | null) {
  return call<{ match_id: string; video_url: string | null }>("set_match_video", {
    p_match_id: matchId,
    p_video_url: videoUrl,
  });
}
