import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { Trophy, Plus, MapPin, LayoutDashboard, Eye, Briefcase, Zap } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { fetchTournamentsManagedBy } from '@/services/tournament/tournaments';
import { usePageMeta } from '@/hooks/usePageMeta';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusChip } from '@/components/admin/TournamentHeader';
import { tournamentManagePath, tournamentPath } from '@/lib/tournamentRoutes';
import type { Tournament } from '@/types/tournament';
import { useHistoryStep } from '@/hooks/useHistoryStep';
import { StartClubNightSheet, clubNightPath } from '@/components/clubnight/StartClubNightSheet';

/** tournaments.club_night (migration 20261215180000); absent until it is applied. */
const isClubNight = (t: Tournament) => (t as Tournament & { club_night?: boolean | null }).club_night === true;

export default function HostTournament() {
  usePageMeta({
    title: "My Tournaments",
    description: "Tournaments you organise.",
  });

  const { session, profile, isAdmin } = useAuth();
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [loading, setLoading] = useState(true);
  // The Club Night sheet is a history step: the phone's Back key closes it.
  const { value: clubNightOpen, go: setClubNightStep, back: closeClubNightStep } = useHistoryStep<boolean>(
    'clubNightSheet',
    false,
    (open) => (open ? false : undefined),
  );
  const lastVenue = tournaments.find((t) => t.venue?.trim())?.venue?.trim() ?? '';

  useEffect(() => {
    async function load() {
      if (!session?.user?.id) {
        setLoading(false);
        return;
      }
      // Created by me, or organised by me (ORGANIZER official).
      const data = await fetchTournamentsManagedBy([session.user.id, profile?.id ?? ""]);
      setTournaments((data as Tournament[] | null) ?? []);
      setLoading(false);
    }
    load();
  }, [session, profile?.id]);

  const createButton = (
    <Link
      href="/host-tournament/new"
      className="inline-flex items-center gap-2 bg-primary hover:bg-primary/90 text-primary-foreground px-5 py-2.5 rounded-xl font-bold transition-colors shadow-lg shadow-primary/20"
    >
      <Plus className="w-4 h-4" /> Create tournament
    </Link>
  );

  // A quick knockout on a regular playing evening: players join at the venue.
  const clubNightButton = session ? (
    <button
      type="button"
      onClick={() => setClubNightStep(true)}
      className="inline-flex min-h-[44px] items-center gap-2 bg-card hover:bg-muted border border-primary/50 text-primary px-5 py-2.5 rounded-xl font-bold transition-colors"
    >
      <Zap className="w-4 h-4" /> Start a Club Night
    </button>
  ) : null;

  return (
    <div className="min-h-screen bg-background text-foreground pb-24 lg:pb-8">
      <PageHeader
        backTo="/tournaments"
        badge="Organiser"
        badgeIcon={<Trophy className="w-3.5 h-3.5" />}
        title="My Tournaments"
        subtitle="Tournaments you created. Open one to set it up, run the draw and go live."
        align="left"
      >
        <div className="flex flex-wrap gap-2">
          {createButton}
          {clubNightButton}
        </div>
      </PageHeader>
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-40 rounded-2xl bg-card animate-pulse" />
            ))}
          </div>
        ) : tournaments.length === 0 ? (
          <div className="text-center py-16 bg-card/50 rounded-3xl border border-border shadow-sm">
            <Briefcase className="w-12 h-12 text-faint mx-auto mb-4" />
            <h3 className="text-xl font-bold mb-2">No tournaments yet</h3>
            <p className="text-muted-foreground mb-6 max-w-sm mx-auto">Create one in four short steps. It stays a private draft until you go live.</p>
            <div className="flex flex-wrap justify-center gap-2">{createButton}{clubNightButton}</div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {tournaments.map((t) => (
              <div
                key={t.id}
                className="bg-card border border-border shadow-sm rounded-2xl p-5 flex flex-col justify-between hover:border-primary/30 transition-colors"
              >
                <div>
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    <StatusChip status={t.status} />
                    {isClubNight(t) && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2.5 py-1 text-[10px] font-black uppercase tracking-widest text-primary">
                        <Zap className="w-3 h-3" aria-hidden /> Club Night
                      </span>
                    )}
                  </div>
                  <h3 className="text-lg font-black leading-tight mb-2 text-foreground">{t.name}</h3>
                  <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                    <MapPin className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{t.venue || 'No venue yet'} · {t.format_family === 'TEAM' ? 'Team event' : 'Open event'}</span>
                  </div>
                </div>

                <div className="mt-5 pt-4 border-t border-border grid grid-cols-2 gap-2">
                  <Link
                    href={tournamentManagePath(t.id)}
                    className="w-full flex items-center justify-center gap-2 bg-primary hover:bg-primary/90 text-primary-foreground py-2 rounded-lg text-xs font-bold transition-colors"
                  >
                    <LayoutDashboard className="w-3.5 h-3.5" /> Manage
                  </Link>
                  <Link
                    href={tournamentPath(t.id)}
                    className="w-full flex items-center justify-center gap-2 bg-muted hover:bg-muted-strong text-soft py-2 rounded-lg text-xs font-bold transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5" /> Public page
                  </Link>
                  {isClubNight(t) && ['upcoming', 'active'].includes(t.status) && (
                    <Link
                      href={clubNightPath(t.id)}
                      className="col-span-2 w-full min-h-[44px] flex items-center justify-center gap-2 border border-primary/50 text-primary hover:bg-primary/10 rounded-lg text-xs font-bold transition-colors"
                    >
                      <Zap className="w-3.5 h-3.5" /> Club Night console
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <StartClubNightSheet open={clubNightOpen} onClose={() => closeClubNightStep()} defaultVenue={lastVenue} />
    </div>
  );
}
