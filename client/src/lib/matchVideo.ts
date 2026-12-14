import type { MatchView } from "@/lib/matchView";
import { DISCIPLINE_LABELS } from "@/lib/matchView";

/**
 * "Watch" links on tournament matches: YouTube link parsing, and suggestions
 * that pair the club channel's uploads (site_data "videos") with a match, for
 * an organiser to confirm. The club's titles read like
 * "A & B vs C & D | Men's Doubles Final | Open Tournament August 2026".
 */

const YT_ID = /^[A-Za-z0-9_-]{11}$/;

/** The 11-character YouTube id of a watch / youtu.be / live / shorts / embed link. */
export function youTubeId(url: string | null | undefined): string | null {
  const raw = (url ?? "").trim();
  if (!raw) return null;
  if (YT_ID.test(raw)) return raw;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www|m)\./, "");
  let id: string | null = null;
  if (host === "youtu.be") id = u.pathname.slice(1).split("/")[0];
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (u.pathname === "/watch") id = u.searchParams.get("v");
    else {
      const m = /^\/(?:live|shorts|embed)\/([^/?#]+)/.exec(u.pathname);
      id = m?.[1] ?? null;
    }
  }
  return id && YT_ID.test(id) ? id : null;
}

/** Start offset in seconds from `t=1h2m3s` / `t=42` / `start=42`, if any. */
export function youTubeStart(url: string | null | undefined): number | null {
  try {
    const u = new URL((url ?? "").trim());
    const t = u.searchParams.get("t") ?? u.searchParams.get("start");
    if (!t) return null;
    if (/^\d+$/.test(t)) return Number(t);
    const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t);
    if (!m || !m[0]) return null;
    return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
  } catch {
    return null;
  }
}

export function youTubeWatchUrl(id: string, start?: number | null): string {
  return `https://www.youtube.com/watch?v=${id}${start ? `&t=${start}s` : ""}`;
}

export function youTubeThumbnail(id: string): string {
  return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
}

/** One entry of site_data "videos" (only the fields used here). */
export interface ClubVideo {
  videoId: string;
  title: string;
  youtubeTitle?: string;
  publishedAt?: string;
  tournament?: string;
  hidden?: boolean;
}

export interface VideoSuggestion {
  video: ClubVideo;
  score: number;
  /** Short reasons shown to the organiser ("both names", "Final"). */
  why: string[];
}

const STOP = new Set(["and", "the", "vs", "tournament", "open", "club", "iisc", "badminton", "match", "with"]);

function words(text: string | null | undefined): string[] {
  return (text ?? "")
    .toLowerCase()
    .replace(/[’']/g, "")
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !STOP.has(w));
}

/** Whole words (after joining "semi-final" → "semifinal") that name a round. */
function roundWords(roundName: string): string[] {
  const r = roundName.toLowerCase().replace(/[\s-]+/g, "");
  if (r.includes("semi")) return ["semifinal", "semifinals", "semis", "sf"];
  if (r.includes("quarter")) return ["quarterfinal", "quarterfinals", "qf"];
  if (r.includes("final")) return ["final", "finals"];
  return [];
}

/**
 * Club videos that look like `match`, best first. A video needs a name from
 * both sides, or one side plus the same event and most other signals.
 * Hidden videos are never suggested.
 */
export function suggestVideosForMatch(
  match: MatchView,
  tournamentName: string,
  videos: ClubVideo[],
  limit = 5,
): VideoSuggestion[] {
  const sideWords = match.sides.map((s) => new Set(words(s.label)));
  const tWords = new Set(words(tournamentName));
  const year = /\b(19|20)\d{2}\b/.exec(tournamentName)?.[0] ?? null;
  const disc = match.discipline ? DISCIPLINE_LABELS[match.discipline].toLowerCase().replace(/[’']/g, "") : null;
  const rounds = roundWords(match.roundName);
  const playedAt = Date.parse(match.endedAt ?? match.startedAt ?? match.scheduledAt ?? "");

  const out: VideoSuggestion[] = [];
  for (const video of videos) {
    if (video.hidden || !video.videoId) continue;
    const text = `${video.youtubeTitle ?? ""} ${video.title} ${video.tournament ?? ""}`;
    const lower = text.toLowerCase().replace(/[’']/g, "");
    const tw = new Set(words(text));
    // "Semi-final" / "Quarter Final" read as one word for round matching.
    const roundTokens = new Set(words(lower.replace(/\b(semi|quarter)[\s-]+final/g, "$1final")));
    const why: string[] = [];
    let score = 0;

    const sideHits = sideWords.filter((ws) => [...ws].some((w) => tw.has(w))).length;
    if (sideHits === 2) {
      score += 6;
      why.push("both sides' names");
    } else if (sideHits === 1) {
      score += 2;
      why.push("one side's name");
    }
    const discHit = !!disc && lower.replace(/s\b/g, "").includes(disc.replace(/s\b/g, ""));
    if (discHit) {
      score += 2;
      why.push(DISCIPLINE_LABELS[match.discipline!]);
    }
    if (rounds.some((r) => roundTokens.has(r))) {
      score += 1;
      why.push(match.roundName);
    }
    const tHits = [...tWords].filter((w) => tw.has(w)).length;
    if (tHits >= 1 && (!year || lower.includes(year))) {
      score += 2;
      why.push("tournament name");
    }
    const published = Date.parse(video.publishedAt ?? "");
    if (Number.isFinite(playedAt) && Number.isFinite(published)) {
      const days = (published - playedAt) / 86_400_000;
      if (days >= -1 && days <= 21) {
        score += 1;
        why.push("uploaded soon after");
      }
    }
    // One side's name alone is common (players enter several events): it
    // also needs the same event and most other signals.
    if (sideHits === 2 || (sideHits === 1 && discHit && score >= 6)) out.push({ video, score, why });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}
