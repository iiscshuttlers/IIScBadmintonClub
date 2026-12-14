// ─────────────────────────────────────────────────────────────────────────────
// calendar-feed
//
// A live calendar of one player's tournament matches, for "Subscribe" in
// Google Calendar, Apple Calendar or Outlook:
//
//   GET /functions/v1/calendar-feed?t=<token>   →  text/calendar (RFC 5545)
//
// The token comes from my_calendar_token() (migration 20261215180000,
// calendar_feed_tokens) and is the only credential: calendar apps can't send
// auth headers, so this function is deployed with verify_jwt = false. An
// unknown or malformed token is a plain 404 that says nothing else.
//
// The feed holds the player's matches (player1..4) that have a time, from
// 14 days ago onward, in tournaments that aren't drafts or in the trash (the
// service role bypasses RLS, so that filter is explicit here). Walkovers and
// cancelled matches stay in the feed as CANCELLED so calendars drop them.
// The text itself is built by _shared/ics.ts.
// ─────────────────────────────────────────────────────────────────────────────
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";
import { buildMatchFeed, FEED_PAST_DAYS, isFeedToken, type FeedMatch } from "../_shared/ics.ts";

// Absolute links to match pages (same base as the registration emails).
const SITE_URL = (Deno.env.get("PUBLIC_SITE_URL") ?? "https://iiscshuttlers.github.io/IIScBadmintonClub").replace(/\/$/, "");
const MAX_MATCHES = 500;

const admin = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", {
  auth: { persistSession: false, autoRefreshToken: false },
});

const plain = (status: number, body: string) =>
  new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

const MATCH_COLUMNS =
  "id, tournament_id, category, round_name, rubber_label, team1_label, team2_label, court_number, scheduled_at, status, score, schedule_revision, tournaments!inner(name, status)";

Deno.serve(async (req) => {
  if (req.method !== "GET" && req.method !== "HEAD") return plain(405, "Method not allowed");

  const token = new URL(req.url).searchParams.get("t")?.trim() ?? "";
  if (!isFeedToken(token)) return plain(404, "Not found");

  try {
    const { data: owner, error: tokenError } = await admin
      .from("calendar_feed_tokens")
      .select("player_id")
      .eq("token", token)
      .maybeSingle();
    if (tokenError) throw tokenError;
    if (!owner?.player_id) return plain(404, "Not found");

    const playerId: string = owner.player_id;
    const since = new Date(Date.now() - FEED_PAST_DAYS * 24 * 60 * 60 * 1000).toISOString();
    const { data, error } = await admin
      .from("tournament_matches")
      .select(MATCH_COLUMNS)
      .or(`player1_id.eq.${playerId},player2_id.eq.${playerId},player3_id.eq.${playerId},player4_id.eq.${playerId}`)
      .not("tournaments.status", "in", "(draft,deleted)")
      .not("scheduled_at", "is", null)
      .gte("scheduled_at", since)
      .order("scheduled_at", { ascending: true })
      .limit(MAX_MATCHES);
    if (error) throw error;

    // deno-lint-ignore no-explicit-any
    const matches: FeedMatch[] = (data ?? []).map((m: any) => ({
      id: m.id,
      tournament_id: m.tournament_id,
      category: m.category,
      round_name: m.round_name,
      rubber_label: m.rubber_label,
      team1_label: m.team1_label,
      team2_label: m.team2_label,
      court_number: m.court_number,
      scheduled_at: m.scheduled_at,
      status: m.status,
      score: m.score,
      schedule_revision: m.schedule_revision,
      tournament_name: Array.isArray(m.tournaments) ? m.tournaments[0]?.name : m.tournaments?.name,
    }));

    const body = buildMatchFeed(matches, SITE_URL);
    return new Response(req.method === "HEAD" ? null : body, {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": 'inline; filename="my-matches.ics"',
        // Calendar apps poll on their own schedule; keep shared caches out of it.
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch (e) {
    console.error("[calendar-feed] failed", e);
    return plain(500, "Calendar unavailable. Try again later.");
  }
});
