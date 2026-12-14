import { useMemo, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { toast } from "sonner";
import { Award, ChevronRight, Crown, HeartHandshake, Loader2, Sparkles, Target, TrendingUp } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { useAuth } from "@/contexts/AuthContext";
import { usePlayers } from "@/hooks/usePlayers";
import { useEarlierSeasonPlayers, useSeasonStandings } from "@/hooks/queries/useSeasonStandings";
import { useSaveSpiritAward, useSeasonAwardPicks } from "@/hooks/queries/useYearInReview";
import { currentYearIST } from "@/lib/dates";
import { displayName } from "@/lib/displayName";
import {
  SPIRIT_NOTE_MAX,
  cleanSpiritNote,
  computeSeasonAwards,
  spiritPickFor,
  type AwardClimber,
  type AwardId,
  type SeasonAward,
  type SpiritPick,
} from "@/lib/seasonAwards";
import { seasonRacePath } from "@/lib/seasonRace";

const ICONS: Record<AwardId, ReactNode> = {
  player: <Crown className="h-4 w-4 text-gold" aria-hidden />,
  newcomer: <Sparkles className="h-4 w-4 text-primary" aria-hidden />,
  wins: <Target className="h-4 w-4 text-primary" aria-hidden />,
  improved: <TrendingUp className="h-4 w-4 text-success" aria-hidden />,
  spirit: <HeartHandshake className="h-4 w-4 text-primary" aria-hidden />,
};

/**
 * Season awards on the year in review: Player of the Year, Best Newcomer,
 * Most Wins and Most Improved from the season race and rank history, and a
 * Spirit award that a club admin picks here. Hidden while the season race
 * isn't deployed (unless a Spirit award is stored, or for admins).
 */
export function SeasonAwardsBlock({
  year,
  climbers,
  nameOf,
}: {
  year: number;
  climbers: readonly AwardClimber[];
  nameOf?: (playerId: string) => string | undefined;
}) {
  const { isAdmin } = useAuth();
  const standings = useSeasonStandings(year);
  const available = Array.isArray(standings.data);
  const earlier = useEarlierSeasonPlayers(year, available);
  const picks = useSeasonAwardPicks();
  const spirit = spiritPickFor(picks.data ?? {}, year);
  const [picking, setPicking] = useState(false);

  const awards = useMemo(
    () =>
      computeSeasonAwards({
        standings: standings.data ?? [],
        earlierPlayerIds: earlier.data ?? null,
        climbers,
        spirit,
        nameOf,
      }),
    [standings.data, earlier.data, climbers, spirit, nameOf],
  );

  // Wait for every source so awards don't pop in one by one.
  const settled = !standings.isPending && (!available || !earlier.isPending) && !picks.isPending;
  if (!settled) return null;
  if (awards.length === 0 && !isAdmin) return null;
  const current = currentYearIST();

  return (
    <section aria-labelledby="season-awards-title" className="rounded-3xl border border-border bg-card p-4 sm:p-5">
      <h2 id="season-awards-title" className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-muted-foreground">
        <Award className="h-4 w-4 text-gold" aria-hidden />
        Season awards
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">
        From the season race{year === current ? " so far" : ""}: points from the year&apos;s individual events.
      </p>

      {awards.length > 0 ? (
        <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {awards.map((a) => (
            <AwardCard key={a.id} award={a} />
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">No awards for {year} yet.</p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
        {available && (
          <Link
            href={seasonRacePath(year)}
            className="inline-flex min-h-[44px] items-center gap-1 text-sm font-black text-primary hover:underline underline-offset-2"
          >
            See the {year} season race <ChevronRight className="h-4 w-4" aria-hidden />
          </Link>
        )}
        {isAdmin && !picking && (
          <button
            type="button"
            onClick={() => setPicking(true)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-border-strong px-3 text-sm font-black text-soft hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <HeartHandshake className="h-4 w-4 text-primary" aria-hidden />
            {spirit ? "Change the Spirit award" : "Choose the Spirit award"}
          </button>
        )}
      </div>

      {isAdmin && picking && <SpiritPicker year={year} current={spirit} onDone={() => setPicking(false)} />}
    </section>
  );
}

function AwardCard({ award }: { award: SeasonAward }) {
  const single = award.winners.length === 1 ? award.winners[0] : null;
  return (
    <li className="rounded-2xl border border-border bg-background/60 p-3">
      <span className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-muted-foreground">
        {ICONS[award.id]}
        {award.title}
      </span>
      <div className="mt-2 flex items-center gap-2 min-w-0">
        {single && <Avatar src={single.avatarUrl} name={single.name} size="sm" />}
        <span className="min-w-0 break-words text-sm font-black text-foreground">
          {award.winners.map((w, i) => (
            <span key={w.playerId}>
              {i > 0 && <span className="font-medium text-muted-foreground"> &amp; </span>}
              <Link href={`/player/${w.playerId}`} className="inline-flex min-h-[44px] items-center hover:text-primary hover:underline underline-offset-2">
                {displayName(w.name)}
              </Link>
            </span>
          ))}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        {award.stat}
        {award.winners.length > 1 ? " each (shared)" : ""}
      </p>
      {award.note && <p className="mt-1 break-words text-xs text-soft">&ldquo;{award.note}&rdquo;</p>}
    </li>
  );
}

/** Admin: pick the year's Spirit award (any member) with an optional line on why. */
function SpiritPicker({ year, current, onDone }: { year: number; current: SpiritPick | null; onDone: () => void }) {
  const players = usePlayers();
  const save = useSaveSpiritAward();
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<{ id: string; name: string } | null>(
    current ? { id: current.player_id, name: current.name } : null,
  );
  const [note, setNote] = useState(current?.note ?? "");

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    return ((players.data ?? []) as Array<{ id: string; full_name?: string | null }>)
      .filter((p) => p.id && (p.full_name ?? "").toLowerCase().includes(q))
      .slice(0, 6);
  }, [players.data, query]);

  const submit = (pick: SpiritPick | null) =>
    save.mutate(
      { year, pick },
      {
        onSuccess: () => {
          toast.success(pick ? `Spirit award ${year}: ${displayName(pick.name)}` : `Spirit award ${year} removed`);
          onDone();
        },
        onError: () => toast.error("Couldn't save the Spirit award"),
      },
    );

  return (
    <form
      className="mt-3 space-y-3 rounded-2xl border border-border-strong bg-background/60 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (chosen) submit({ player_id: chosen.id, name: chosen.name, note: cleanSpiritNote(note) || null });
      }}
    >
      <p className="text-sm font-black">Spirit of the Club {year}</p>
      <label className="block">
        <span className="text-xs font-bold text-muted-foreground">Player</span>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={chosen ? displayName(chosen.name) : "Type a name…"}
          className="mt-1 w-full min-h-[44px] rounded-xl border border-border bg-background px-3 text-sm font-semibold outline-none focus:border-primary focus:ring-2 focus:ring-primary/40"
        />
      </label>
      {players.isPending && query.trim().length >= 2 && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading players…
        </p>
      )}
      {matches.length > 0 && (
        <ul className="space-y-1" aria-label="Matching players">
          {matches.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                aria-pressed={chosen?.id === p.id}
                onClick={() => {
                  setChosen({ id: p.id, name: p.full_name ?? "" });
                  setQuery("");
                }}
                className="flex w-full min-h-[44px] items-center rounded-xl px-3 text-left text-sm font-bold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {displayName(p.full_name)}
              </button>
            </li>
          ))}
        </ul>
      )}
      {chosen && (
        <p className="text-sm">
          Chosen: <span className="font-black">{displayName(chosen.name)}</span>
        </p>
      )}
      <label className="block">
        <span className="text-xs font-bold text-muted-foreground">Why (optional, shown with the award)</span>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value.slice(0, SPIRIT_NOTE_MAX))}
          maxLength={SPIRIT_NOTE_MAX}
          rows={2}
          className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/40"
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={!chosen || save.isPending}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground disabled:opacity-60"
        >
          {save.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Save
        </button>
        {current && (
          <button
            type="button"
            disabled={save.isPending}
            onClick={() => submit(null)}
            className="inline-flex min-h-[44px] items-center rounded-xl border border-border-strong px-4 text-sm font-black text-destructive disabled:opacity-60"
          >
            Remove
          </button>
        )}
        <button
          type="button"
          onClick={onDone}
          className="inline-flex min-h-[44px] items-center rounded-xl px-4 text-sm font-black text-muted-foreground hover:bg-muted"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
