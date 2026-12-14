import type { Placement } from "@/lib/certificate";
import { MATCH_VIEW_COLUMNS, toMatchView, type MatchRow, type MatchView } from "@/lib/matchView";
import { youTubeId, youTubeStart } from "@/lib/matchVideo";
import type { RankChangeRow } from "@/lib/rankChanges";
import {
  countsForSeason,
  finalMatchByCategory,
  isDecidedRow,
  seasonRows,
  seasonYearOf,
  sideOf,
  tournamentSeasonPoints,
  type EventPoints,
  type TournamentPoints,
} from "@/lib/seasonRace";
import { isUuid } from "@/lib/tournamentRoutes";

/**
 * "Your tournament" recap (/tournaments/:id/recap[?player=<id>]): one
 * player's matches, best finish per event, season points earned there, rank
 * change, certificate and match videos. Pure: callers fetch every match of
 * the tournament (finals and rounds are read from the whole draw).
 */

export interface RecapMatchRow extends MatchRow {
  advances_to_match_loser?: string | null;
  video_url?: string | null;
}

export const RECAP_MATCH_COLUMNS = `${MATCH_VIEW_COLUMNS}, advances_to_match_loser, video_url`;

export interface RecapTournament {
  id: string;
  name: string;
  start_date: string | null;
  end_date?: string | null;
  status: string;
  format_family?: string | null;
}

export function tournamentRecapPath(tournamentId: string, playerId?: string | null): string {
  const base = `/tournaments/${encodeURIComponent(tournamentId)}/recap`;
  return playerId ? `${base}?player=${encodeURIComponent(playerId)}` : base;
}

/** `?player=` from the URL, only when it is a player id. */
export function parseRecapPlayer(search: string | URLSearchParams): string | null {
  const params = typeof search === "string" ? new URLSearchParams(search) : search;
  const raw = (params.get("player") ?? "").trim();
  return isUuid(raw) ? raw : null;
}

export type FinishKind = "winner" | "runnerUp" | "third" | "fourth" | "semi" | "round" | "playing" | "team";

export interface EventFinish {
  kind: FinishKind;
  /** "Winner", "Runner-up", "Semi-final", "Quarter-Final", "Still playing". */
  label: string;
  /** For "round": how deep (higher is further); orders finishes across events. */
  depth?: number;
}

export interface RecapMatch {
  id: string;
  roundName: string;
  round: number | null;
  /** The player's side and the other side, as the draw names them. */
  mySide: string;
  opponent: string;
  result: "won" | "lost" | null;
  walkover: boolean;
  /** Game scores from the player's side ("21–18, 19–21, 21–15"), "Walkover", or "". */
  score: string;
  statusLabel: string;
  videoId: string | null;
  videoStart: number | null;
}

export interface RecapEvent {
  key: string;
  /** Raw category, as the certificate and Results panel use it. */
  category: string | null;
  label: string;
  team: boolean;
  finish: EventFinish;
  /** The player's side label in the event's last match (pairs share one certificate). */
  sideLabel: string;
  /** Winner or runner-up: a certificate can be made. */
  certificate: Extract<Placement, "winner" | "runnerUp"> | null;
  points: EventPoints | null;
  matches: RecapMatch[];
}

export interface RecapVideo {
  matchId: string;
  videoId: string;
  start: number | null;
  title: string;
}

export interface RecapRankChange {
  before: number | null;
  after: number | null;
  /** Places gained (negative = dropped); null when unranked before or after. */
  change: number | null;
}

export interface TournamentRecap {
  played: boolean;
  events: RecapEvent[];
  wins: number;
  losses: number;
  /** Null when the tournament doesn't count for the season race (team format, not started). */
  points: TournamentPoints | null;
  seasonYear: number | null;
  rankChange: RecapRankChange | null;
  videos: RecapVideo[];
  best: { finish: EventFinish; event: string } | null;
}

export interface TournamentRecapInput {
  tournament: RecapTournament;
  rows: readonly RecapMatchRow[];
  playerId: string;
  /** Overall-list rank changes (tournament_rank_changes); empty when not available. */
  rankChanges?: readonly RankChangeRow[];
}

const FINISH_ORDER: Record<FinishKind, number> = {
  winner: 0,
  runnerUp: 1,
  third: 2,
  semi: 3,
  fourth: 3,
  round: 4,
  playing: 5,
  team: 6,
};

/** Better finish first; deeper rounds beat earlier ones. */
export function compareFinish(a: EventFinish, b: EventFinish): number {
  return FINISH_ORDER[a.kind] - FINISH_ORDER[b.kind] || (b.depth ?? 0) - (a.depth ?? 0);
}

const realOpponents = (v: MatchView) => v.sides.every((s) => !s.isBye && !s.isTbd);

function scoreFrom(v: MatchView, mine: 0 | 1): string {
  if (v.state === "walkover") return "Walkover";
  if (v.games.length) return v.games.map((g) => (mine === 0 ? `${g.side1}–${g.side2}` : `${g.side2}–${g.side1}`)).join(", ");
  return v.scoreText ?? "";
}

function byOrder(a: { round: number | null; match_number: number | null }, b: { round: number | null; match_number: number | null }) {
  return (a.round ?? 0) - (b.round ?? 0) || (a.match_number ?? 0) - (b.match_number ?? 0);
}

const isUndecided = (v: MatchView) => v.state === "scheduled" || v.state === "unscheduled" || v.state === "live";

/**
 * The partner's part of a pair label ("Asha & Bala", playing as Asha → "Bala").
 * Null for singles, or when the player's own name can't be found in it.
 */
export function partnerFrom(sideLabel: string, playerName: string): string | null {
  const parts = sideLabel.split(/\s*(?:&|\/|,|\band\b)\s*/i).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const me = norm(playerName);
  if (!me) return null;
  const rest = parts.filter((p) => norm(p) !== me);
  if (rest.length === parts.length) {
    // Not an exact match: try the first name ("Asha K" in the profile, "Asha" in the draw).
    const first = norm(playerName.trim().split(/\s+/)[0] ?? "");
    const loose = parts.filter((p) => norm(p.split(/\s+/)[0] ?? "") !== first);
    return first && loose.length === parts.length - 1 ? loose.join(" & ") : null;
  }
  return rest.length ? rest.join(" & ") : null;
}

export function buildTournamentRecap(input: TournamentRecapInput): TournamentRecap {
  const { tournament, playerId } = input;
  const rows = [...input.rows].sort(byOrder);
  const individual = seasonRows(rows);
  const finals = finalMatchByCategory(individual);
  const counts = countsForSeason(tournament);
  const points = counts ? tournamentSeasonPoints(rows, playerId) : null;
  const pointsBy = new Map((points?.events ?? []).map((e) => [e.category, e]));

  // The player's rows, grouped by event: team rubbers share one "Team event".
  type Group = { key: string; category: string | null; team: boolean; rows: RecapMatchRow[] };
  const groups = new Map<string, Group>();
  for (const r of rows) {
    if (sideOf(r, playerId) == null) continue;
    const team = r.tie_id != null;
    const key = team ? "team" : `cat:${r.category ?? ""}`;
    const g = groups.get(key) ?? { key, category: team ? null : r.category, team, rows: [] };
    g.rows.push(r);
    groups.set(key, g);
  }

  const events: RecapEvent[] = [];
  const videos: RecapVideo[] = [];
  let wins = 0;
  let losses = 0;

  for (const g of groups.values()) {
    const views = g.rows.map((r) => ({ row: r, view: toMatchView(r) }));
    const matches: RecapMatch[] = [];
    for (const { row, view } of views) {
      if (!realOpponents(view) || view.state === "cancelled") continue;
      const mine: 0 | 1 = sideOf(row, playerId) === 1 ? 0 : 1;
      const decided = view.state === "completed" || view.state === "walkover";
      const result = decided && view.sides.some((s) => s.isWinner) ? (view.sides[mine].isWinner ? "won" : "lost") : null;
      if (result === "won") wins += 1;
      if (result === "lost") losses += 1;
      const videoId = youTubeId(row.video_url);
      const videoLabel = g.team ? view.rubberLabel || view.categoryLabel || "Rubber" : view.categoryLabel;
      matches.push({
        id: view.id,
        roundName: view.roundName,
        round: view.round,
        mySide: view.sides[mine].label,
        opponent: view.sides[mine === 0 ? 1 : 0].label,
        result,
        walkover: view.state === "walkover",
        score: scoreFrom(view, mine),
        statusLabel: view.statusLabel,
        videoId,
        videoStart: videoId ? youTubeStart(row.video_url) : null,
      });
      if (videoId) {
        videos.push({ matchId: view.id, videoId, start: youTubeStart(row.video_url), title: [videoLabel, view.roundName].filter(Boolean).join(" · ") });
      }
    }

    const label = g.team ? "Team event" : views[0]?.view.categoryLabel || g.category || "Event";
    const last = views[views.length - 1];
    let finish: EventFinish;
    let sideLabel = last ? last.view.sides[sideOf(last.row, playerId) === 1 ? 0 : 1].label : "";
    let certificate: RecapEvent["certificate"] = null;

    if (g.team) {
      finish = { kind: "team", label: "Team event" };
    } else {
      const final = finals.get(g.category);
      const finalSide = final ? sideOf(final, playerId) : null;
      const third = views.find(({ row }) => /3RD/i.test(row.match_code ?? "") && isDecidedRow(row));
      const real = views.filter(({ view }) => realOpponents(view) && view.state !== "cancelled");
      const deepest = [...real].sort((a, b) => byOrder(b.row, a.row))[0];
      if (final && finalSide != null) {
        const won = final.winner_side === finalSide;
        finish = { kind: won ? "winner" : "runnerUp", label: won ? "Winner" : "Runner-up" };
        certificate = won ? "winner" : "runnerUp";
        sideLabel = (finalSide === 1 ? final.team1_label : final.team2_label) ?? sideLabel;
      } else if (third) {
        const won = third.row.winner_side === sideOf(third.row, playerId);
        finish = { kind: won ? "third" : "fourth", label: won ? "Third place" : "Fourth place" };
      } else if (real.some(({ view }) => isUndecided(view))) {
        finish = { kind: "playing", label: "Still playing" };
      } else if (
        deepest &&
        (/semi/i.test(deepest.view.roundName) || (!!final?.match_code && deepest.row.advances_to_match === final.match_code))
      ) {
        finish = { kind: "semi", label: "Semi-final" };
      } else {
        const depthRow = deepest ?? last;
        finish = { kind: "round", label: depthRow?.view.roundName || "Took part", depth: depthRow?.row.round ?? 0 };
      }
    }

    events.push({
      key: g.key,
      category: g.category,
      label,
      team: g.team,
      finish,
      sideLabel,
      certificate,
      points: g.team ? null : pointsBy.get(g.category) ?? null,
      matches,
    });
  }

  events.sort((a, b) => compareFinish(a.finish, b.finish) || a.label.localeCompare(b.label));

  const rc = (input.rankChanges ?? []).find((r) => r.tournament_id === tournament.id && r.player_id === playerId);
  const rankChange: RecapRankChange | null =
    rc && (rc.rank_before != null || rc.rank_after != null)
      ? {
          before: rc.rank_before,
          after: rc.rank_after,
          change: rc.rank_before != null && rc.rank_after != null ? rc.rank_before - rc.rank_after : null,
        }
      : null;

  const top = events[0];
  return {
    played: events.length > 0,
    events,
    wins,
    losses,
    points,
    seasonYear: counts ? seasonYearOf(tournament.start_date) : null,
    rankChange,
    videos,
    best: top && top.finish.kind !== "team" ? { finish: top.finish, event: top.label } : null,
  };
}

/** One line for the share sheet: "Runner-up in Men's Doubles · 4 wins". */
export function recapHeadline(recap: Pick<TournamentRecap, "best" | "wins" | "losses">): string {
  const parts: string[] = [];
  const b = recap.best;
  if (b && (b.finish.kind === "winner" || b.finish.kind === "runnerUp" || b.finish.kind === "third" || b.finish.kind === "fourth")) {
    parts.push(`${b.finish.label} in ${b.event}`);
  } else if (b && b.finish.kind === "semi") {
    parts.push(`Semi-finalist in ${b.event}`);
  }
  if (recap.wins + recap.losses > 0) parts.push(`${recap.wins} ${recap.wins === 1 ? "win" : "wins"}, ${recap.losses} ${recap.losses === 1 ? "loss" : "losses"}`);
  return parts.join(" · ");
}
