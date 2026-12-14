import type { OrganizerTeam } from './types';
import { sectionClass } from './shared';

/** One team's roster readiness, as the team dashboard computes it. */
export interface RosterRow {
  team: OrganizerTeam;
  activeCount: number;
  minRequired: number;
  isReady: boolean;
  isFullyReady: boolean;
  pct: number;
  activeMales: number;
  activeFemales: number;
  isMyTeam: boolean;
  note: { text: string; className: string };
}

/** Team rosters: who is short of players, your team first. */
export function TeamRostersSection({
  rosterRows,
  readyTeamCount,
  openRoster,
}: {
  rosterRows: RosterRow[];
  readyTeamCount: number;
  openRoster: (t: OrganizerTeam) => void;
}) {
  return (
    <section className={sectionClass}>
      <h3 className="text-sm font-bold text-foreground">
        Team rosters
        <span className="ml-1.5 text-xs font-medium text-muted-foreground">
          · {rosterRows.length > 0 ? `${readyTeamCount}/${rosterRows.length} ready` : 'no teams yet'}
        </span>
      </h3>

      {(
        rosterRows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No teams yet.</p>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {rosterRows.map((r) => {
              const t = r.team;
              const tag = [r.isMyTeam && 'Your team', t.pool && `Pool ${t.pool}`].filter(Boolean).join(' · ');
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => openRoster(t)}
                  className={`rounded-xl border bg-background/40 p-3 text-left transition hover:bg-muted/60 ${
                    r.isMyTeam ? 'border-warning/70' : 'border-border hover:border-border-strong'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="min-w-0 truncate text-sm font-bold text-foreground">
                      {t.name}
                      {t.short_name && (
                        <span className="ml-1.5 font-mono text-[11px] font-semibold text-muted-foreground">{t.short_name}</span>
                      )}
                    </p>
                    {tag && (
                      <span className={`shrink-0 text-[11px] ${r.isMyTeam ? 'text-warning' : 'text-muted-foreground'}`}>
                        {tag}
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2 text-xs">
                    <span className="text-soft">
                      <strong className="font-bold text-foreground">{r.activeCount}</strong>/{r.minRequired} players
                      <span className="ml-1 text-muted-foreground">({r.activeMales}M, {r.activeFemales}F)</span>
                    </span>
                    <span className={`shrink-0 font-semibold ${r.note.className}`}>{r.note.text}</span>
                  </div>
                  <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        r.isMyTeam ? 'bg-warning' : r.isReady ? 'bg-success' : 'bg-warning'
                      }`}
                      style={{ width: `${r.pct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )
      )}
    </section>
  );
}
