import { Link } from 'wouter';
import { CheckCircle2, ChevronRight, Monitor, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { tournamentManagePath } from '@/lib/tournamentRoutes';
import { useManagedTournaments } from '@/hooks/useManagedTournaments';

/* ------------------------------------------------------------------ */
/* Shared pieces                                                       */
/* ------------------------------------------------------------------ */

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "3" → "Court 3"; a named court ("Centre") is shown as is. */
export const courtLabel = (court: string | number) => (/^\d+$/.test(String(court)) ? `Court ${court}` : String(court));

/** Plain label for a match status or tie state: in_progress / IN_PROGRESS → "Live". */
export function statusLabel(status?: string | null): string {
  const s = (status || 'scheduled').toLowerCase();
  if (s === 'in_progress') return 'Live';
  if (s === 'completed') return 'Done';
  const text = s.replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function StatusText({ status }: { status?: string | null }) {
  const isLive = (status || '').toLowerCase() === 'in_progress';
  return (
    <span className={`text-xs font-semibold whitespace-nowrap ${isLive ? 'text-success' : 'text-muted-foreground'}`}>
      {statusLabel(status)}
    </span>
  );
}

export const sectionClass = 'rounded-2xl border border-border bg-card p-3 sm:p-4 space-y-3';
export const codeClass = 'shrink-0 max-w-[5.5rem] truncate font-mono text-[11px] font-bold text-primary';

export interface HeaderStat {
  value: number;
  label: string;
}

/** Tournament name, one progress bar and up to three inline numbers. */
export function DashboardHeader({
  title,
  tournamentId,
  onRefresh,
  done,
  total,
  percent,
  unit,
  stats,
}: {
  title: string;
  tournamentId: string;
  onRefresh: () => void;
  done: number;
  total: number;
  percent: number;
  unit: string;
  stats: HeaderStat[];
}) {
  // Admins, the creator and Organizers get the full Tournament Manager; umpires keep this console.
  const { canManage } = useManagedTournaments();
  return (
    <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="min-w-0 truncate text-base font-black text-foreground">{title}</h2>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            onClick={onRefresh}
            aria-label="Refresh"
            title="Refresh"
            className="h-8 w-8 p-0 rounded-xl border-border-strong bg-muted text-soft hover:bg-muted-strong hover:text-foreground"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </Button>
          {/* Big screen for the hall: every court's live score and who's up next. */}
          <Link
            href={`/tournaments/${encodeURIComponent(tournamentId)}/venue`}
            aria-label="Venue screen"
            title="Venue screen: live scores and next up on every court, for a TV at the hall"
            className="inline-flex h-8 items-center gap-1 rounded-xl border border-border-strong bg-muted px-2.5 text-xs font-bold text-soft hover:bg-muted-strong hover:text-foreground transition whitespace-nowrap"
          >
            <Monitor className="w-3.5 h-3.5" aria-hidden />
            <span className="hidden sm:inline">Venue screen</span>
          </Link>
          {canManage(tournamentId) && (
            <Link
              href={tournamentManagePath(tournamentId)}
              className="inline-flex h-8 items-center gap-1 rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground hover:bg-primary/90 transition whitespace-nowrap"
            >
              Tournament Manager <ChevronRight className="w-3 h-3" />
            </Link>
          )}
        </div>
      </div>

      <div className="space-y-2">
        <div
          className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-label={`${percent}% of ${unit} done`}
        >
          <div
            className="h-full rounded-full bg-primary transition-all duration-500"
            style={{ width: `${percent}%` }}
          />
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>
            <strong className="font-bold text-foreground">{done}/{total}</strong> {unit} done · {percent}%
          </span>
          {stats.map((s) => (
            <span key={s.label}>
              <strong className="font-bold text-foreground">{s.value}</strong> {s.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export type Tone = 'amber' | 'sky' | 'emerald' | 'slate';

export const TONE: Record<Tone, { idle: string; active: string; count: string }> = {
  amber: {
    idle: 'border-warning/30 bg-warning/5 hover:border-warning/60',
    active: 'border-warning bg-warning/10 ring-2 ring-warning/50',
    count: 'text-warning',
  },
  sky: {
    idle: 'border-info/30 bg-info/5 hover:border-info/60',
    active: 'border-info bg-info/10 ring-2 ring-info/50',
    count: 'text-info',
  },
  emerald: {
    idle: 'border-success/30 bg-success/5 hover:border-success/60',
    active: 'border-success bg-success/10 ring-2 ring-success/50',
    count: 'text-success',
  },
  slate: {
    idle: 'border-border bg-card hover:border-border-strong',
    active: 'border-border-strong bg-muted ring-2 ring-border-strong/50',
    count: 'text-foreground',
  },
};

export interface AttentionItem<K extends string> {
  key: K;
  count: number;
  label: string;
  hint?: string;
  tone: Tone;
}

/**
 * Only the items with something in them are shown. When nothing is pending,
 * a single "All clear" row replaces the grid of zeros.
 */
export function AttentionCards<K extends string>({
  items,
  selected,
  onSelect,
  loading,
}: {
  items: AttentionItem<K>[];
  selected: string;
  onSelect: (key: K) => void;
  loading: boolean;
}) {
  if (loading) {
    return (
      <div className="rounded-2xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
        Checking what needs attention…
      </div>
    );
  }

  const pending = items.filter((item) => item.count > 0);

  if (pending.length === 0) {
    return (
      <div className="flex items-center gap-2 rounded-2xl border border-border bg-card px-4 py-3 text-sm">
        <CheckCircle2 className="w-4 h-4 shrink-0 text-success" />
        <span className="font-semibold text-foreground">All clear</span>
        <span className="text-muted-foreground">— nothing needs you right now</span>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      {pending.map((item) => {
        const tone = TONE[item.tone];
        const isSelected = selected === item.key;
        return (
          <button
            key={item.key}
            type="button"
            onClick={() => onSelect(item.key)}
            aria-pressed={isSelected}
            className={`group rounded-2xl border p-3 text-left transition ${isSelected ? tone.active : tone.idle}`}
          >
            <div className="flex items-center justify-between">
              <span className={`text-2xl font-black leading-none ${tone.count}`}>{item.count}</span>
              <ChevronRight className="w-4 h-4 text-muted-foreground transition-colors group-hover:text-foreground" />
            </div>
            <p className="mt-1.5 text-sm font-semibold leading-tight text-foreground">{item.label}</p>
            {item.hint && <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{item.hint}</p>}
          </button>
        );
      })}
    </div>
  );
}

export interface ViewTab<K extends string> {
  key: K;
  label: string;
  /** Small number after the label ("Matches 61"). */
  count?: number;
  /** Marks a view that has something waiting (live play, teams not ready). */
  alert?: boolean;
}

/**
 * Segmented switcher between the organiser's views. Hidden when there is only
 * one view, so a finished event a non-host opens is just its match list.
 */
export function ViewTabs<K extends string>({
  tabs,
  value,
  onChange,
  idBase,
}: {
  tabs: ViewTab<K>[];
  value: K;
  onChange: (key: K) => void;
  idBase: string;
}) {
  if (tabs.length < 2) return null;
  return (
    <div role="tablist" aria-label="Organiser views" className="flex gap-1 rounded-2xl border border-border bg-card p-1">
      {tabs.map((t) => {
        const active = t.key === value;
        return (
          <button
            key={t.key}
            id={`${idBase}-tab-${t.key}`}
            type="button"
            role="tab"
            aria-selected={active}
            aria-controls={`${idBase}-panel`}
            onClick={() => onChange(t.key)}
            className={`relative inline-flex min-h-[40px] min-w-0 flex-1 items-center justify-center gap-1 rounded-xl px-2 text-xs font-black transition ${
              active ? 'bg-primary text-primary-foreground' : 'text-soft hover:bg-muted hover:text-foreground'
            }`}
          >
            <span className="truncate">{t.label}</span>
            {t.count !== undefined && (
              <span className={`shrink-0 text-[10px] ${active ? 'opacity-80' : 'text-muted-foreground'}`}>{t.count}</span>
            )}
            {t.alert && !active && <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-warning" aria-hidden />}
          </button>
        );
      })}
    </div>
  );
}

export function ShowAllButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="shrink-0 text-xs font-bold text-primary hover:underline">
      Show all
    </button>
  );
}
