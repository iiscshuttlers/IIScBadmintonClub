import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useRoute } from "wouter";
import { CheckCircle2, Loader2, MapPinned, TriangleAlert } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import { PageHeader } from "@/components/ui/PageHeader";
import { usePageMeta } from "@/hooks/usePageMeta";
import { courtCheckin, plainCheckin, useReadinessMatches } from "@/hooks/queries/useCheckins";
import { clockLabel, nextMatchFor, sameCourt } from "@/lib/matchReadiness";
import { courtKey, courtLabel } from "@/lib/matchView";
import { friendlySlotLabel } from "@/lib/slotLabel";
import { matchPath, tournamentPath } from "@/lib/tournamentRoutes";
import { AlertsNudge } from "@/components/notifications/AlertsNudge";

/** Umpires, referees and organisers of this tournament (or club umpires/admins). */
function useIsOfficial(tournamentId: string, ids: string[], clubOfficial: boolean) {
  const q = useQuery({
    queryKey: ["court-checkin-official", tournamentId, ids.join(",")],
    enabled: !!tournamentId && ids.length > 0 && !clubOfficial,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<boolean> => {
      const { data } = await supabase.from("tournament_officials").select("role").eq("tournament_id", tournamentId).in("user_id", ids).limit(1);
      return (data ?? []).length > 0;
    },
  });
  return { isOfficial: clubOfficial || q.data === true, known: clubOfficial || q.isFetched || ids.length === 0 };
}

/**
 * Opened by the venue's check-in QR code (/tournaments/:id/court), one code
 * for every court. Signing in is required (ProtectedRoute); the page then
 * checks the player in straight away, with no extra tap: at their next
 * match's court when it has one, else just "here". Court buttons let them say
 * which court they are standing at. An older per-court code
 * (/tournaments/:id/court/:court) marks that court. Nothing is read from the
 * phone: no location.
 */

type State =
  | { kind: "working" }
  | { kind: "official" }
  | { kind: "done"; court: string | null }
  | { kind: "error"; message: string };

function friendlyError(raw: string): string {
  if (/row-level security|permission|42501/i.test(raw)) {
    return "We couldn't check you in. Only players entered in this tournament can check in, and only while it's being played.";
  }
  if (/not valid|22023/i.test(raw)) return "We don't recognise that court. Ask an organiser for help.";
  return raw || "Couldn't check you in. Try again.";
}

const OPEN = new Set(["scheduled", "pending", "in_progress", "live", "playing", "ongoing"]);

export default function CourtCheckinPage() {
  const [, params] = useRoute<{ id: string; court?: string }>("/tournaments/:id/court/:court?");
  const tournamentId = params?.id ?? "";
  const urlCourt = params?.court ? courtKey(decodeURIComponent(params.court)) : null;
  const { profile, session, isUmpire } = useAuth();
  const myId = profile?.id ?? null;
  const officialIds = useMemo(() => [...new Set([session?.user?.id, myId].filter(Boolean) as string[])], [session?.user?.id, myId]);
  const official = useIsOfficial(tournamentId, officialIds, isUmpire);
  const qc = useQueryClient();
  const [state, setState] = useState<State>({ kind: "working" });
  const started = useRef(false);
  usePageMeta({ title: urlCourt ? `Check in at ${courtLabel(urlCourt)}` : "Check in" });

  const matchesQ = useReadinessMatches(tournamentId, !!tournamentId);
  const matches = useMemo(() => matchesQ.data?.matches ?? [], [matchesQ.data]);
  const next = useMemo(() => (myId ? nextMatchFor(matches, myId) : null), [matches, myId]);
  const nextCourt = next ? courtKey(next.court_number) : null;
  // The courts in play today, for "I'm at a different court".
  const courts = useMemo(() => {
    const keys = new Map<string, string>();
    for (const m of matches) {
      const k = courtKey(m.court_number);
      if (k && OPEN.has((m.status ?? "").toLowerCase())) keys.set(k.toLowerCase(), k);
    }
    return [...keys.values()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [matches]);

  const checkIn = async (court: string | null) => {
    if (!myId) return;
    setState({ kind: "working" });
    try {
      if (court) {
        const res = await courtCheckin(tournamentId, myId, court);
        setState({ kind: "done", court: res.court ?? court });
      } else {
        await plainCheckin(tournamentId, myId);
        setState({ kind: "done", court: null });
      }
      void qc.invalidateQueries({ queryKey: ["tournament_checkins", tournamentId] });
      void qc.invalidateQueries({ queryKey: ["match_presence", tournamentId] });
    } catch (e: any) {
      setState({ kind: "error", message: friendlyError(String(e?.message ?? e?.code ?? "")) });
    }
  };

  // Check in once, as soon as we know the player's next match (or can't).
  useEffect(() => {
    if (started.current || !myId) return;
    if (matchesQ.isPending || !official.known) return;
    started.current = true;
    // An official with nothing to play came to score, not to check in.
    if (official.isOfficial && !next) {
      setState({ kind: "official" });
      return;
    }
    void checkIn(urlCourt ?? nextCourt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myId, urlCourt, nextCourt, matchesQ.isPending, official.known, official.isOfficial, next]);

  const atCourt = state.kind === "done" ? state.court : null;
  const elsewhere = !!next && !!nextCourt && !!atCourt && !sameCourt(nextCourt, atCourt);

  return (
    <>
      <PageHeader compact badge="Check-in" badgeIcon={<MapPinned className="h-3.5 w-3.5 text-primary" />} title={urlCourt ? courtLabel(urlCourt) : "Check in"} backTo={tournamentPath(tournamentId)} />
      <div className="container mx-auto max-w-lg space-y-4 px-4 py-6">
        {state.kind === "working" && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> Checking you in…
          </p>
        )}

        {state.kind === "done" && (
          <div className="space-y-2 rounded-2xl border border-success/40 bg-success/10 p-4" role="status">
            <p className="flex items-center gap-2 text-lg font-black text-foreground">
              <CheckCircle2 className="h-6 w-6 text-success" aria-hidden />
              {state.court ? `You're at ${courtLabel(state.court)}` : "You're checked in"}
            </p>
            <p className="text-sm text-soft">
              {state.court
                ? "The organisers and your opponents can see you're here."
                : "The organisers can see you're here. Your match doesn't have a court yet. You'll get a notification when it does."}
            </p>
          </div>
        )}

        {state.kind === "done" && (
          <AlertsNudge context="checkin" signedIn={!!session} text="Get a notification when you're called to court." />
        )}

        {state.kind === "error" && (
          <div className="space-y-3 rounded-2xl border border-warning/40 bg-warning/10 p-4" role="alert">
            <p className="flex items-center gap-2 font-black text-foreground">
              <TriangleAlert className="h-5 w-5 text-warning" aria-hidden /> Not checked in
            </p>
            <p className="text-sm text-soft">{state.message}</p>
            <button
              type="button"
              onClick={() => void checkIn(urlCourt ?? nextCourt)}
              className="min-h-[44px] rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground"
            >
              Try again
            </button>
          </div>
        )}

        {official.isOfficial && (
          <div className="space-y-2 rounded-2xl border border-primary/40 bg-primary/5 p-4" data-testid="official-shortcut">
            <p className="font-black text-foreground">Here to umpire?</p>
            <p className="text-sm text-soft">Open the umpire panel to score the match on your court.</p>
            <div className="flex flex-wrap gap-2">
              <Link href={tournamentPath(tournamentId, null, { panel: "umpire", court: urlCourt ?? null })}>
                <span className="inline-flex min-h-[44px] items-center rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground">Score a match</span>
              </Link>
            </div>
          </div>
        )}

        {state.kind === "done" && courts.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-bold text-foreground">{atCourt ? "Standing at a different court? Tap it so the organisers know where to find you." : "Tap the court you're standing at, so the organisers know where to find you."}</p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Court you're at">
              {courts.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={!!atCourt && sameCourt(atCourt, c)}
                  onClick={() => void checkIn(c)}
                  className={`min-h-[44px] rounded-xl border px-4 text-sm font-black ${
                    atCourt && sameCourt(atCourt, c) ? "border-primary bg-primary text-primary-foreground" : "border-border-strong bg-card text-soft"
                  }`}
                >
                  {courtLabel(c)}
                </button>
              ))}
            </div>
          </div>
        )}

        {next ? (
          <div className="space-y-1.5 rounded-2xl border border-border bg-card p-4">
            <p className="text-[11px] font-black uppercase tracking-wider text-muted-foreground">Your next match</p>
            <p className="font-black text-foreground">
              {friendlySlotLabel(next.team1_label) || "TBD"} vs {friendlySlotLabel(next.team2_label) || "TBD"}
            </p>
            <p className="text-sm text-soft">
              {[next.category, next.round_name, nextCourt ? courtLabel(nextCourt) : "Court to be set", next.scheduled_at ? clockLabel(next.scheduled_at) : null]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {elsewhere && (
              <p className="text-sm font-bold text-warning">Your match is on {courtLabel(nextCourt!)}, but you're marked at {courtLabel(atCourt!)}. Please go to {courtLabel(nextCourt!)}.</p>
            )}
            <Link href={matchPath(tournamentId, next.id)}>
              <span className="inline-block pt-1 text-sm font-bold text-primary">Open the match</span>
            </Link>
          </div>
        ) : (
          matchesQ.isSuccess && state.kind === "done" && (
            <p className="text-sm text-muted-foreground">You have no matches left to play in this tournament.</p>
          )
        )}

        <Link href={tournamentPath(tournamentId)}>
          <span className="inline-block text-sm font-bold text-primary">Open the tournament</span>
        </Link>
      </div>
    </>
  );
}
