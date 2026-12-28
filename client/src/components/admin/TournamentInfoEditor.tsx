import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { Info, Loader2 } from "lucide-react";
import { CollapsibleSection } from "@/components/ui/CollapsibleSection";
import {
  TOURNAMENT_INFO_FIELDS,
  parseTournamentInfo,
  sameTournamentInfo,
  tournamentInfoItems,
  type TournamentInfo,
} from "@/lib/tournamentInfo";
import { tournamentPath } from "@/lib/tournamentRoutes";
import { saveTournamentInfo } from "@/services/tournament/tournamentInfo";

const labelCls = "block text-xs font-black text-muted-foreground mb-1";
const inputCls =
  "w-full rounded-xl border border-border-strong bg-muted px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-primary/40";

/**
 * Settings → "Info for players": reporting time, rules, shuttle, late policy,
 * dress code and notes. Saved on its own (not with the form above) through
 * set_tournament_info; shown to everyone on the tournament's Overview tab,
 * empty fields left out. Hidden until the migration adds tournaments.info
 * (the row then has no `info` key).
 */
export function TournamentInfoEditor({ tournament }: { tournament: { id: string; info?: unknown } }) {
  const qc = useQueryClient();
  const available = "info" in tournament;
  const [saved, setSaved] = useState<TournamentInfo>(() => parseTournamentInfo(tournament.info));
  const [draft, setDraft] = useState<Record<string, string>>(() => ({ ...parseTournamentInfo(tournament.info) }));
  const [saving, setSaving] = useState(false);
  const dirty = !sameTournamentInfo(draft, saved);

  // Another tournament picked: start from its saved info.
  useEffect(() => {
    const next = parseTournamentInfo(tournament.info);
    setSaved(next);
    setDraft({ ...next });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tournament.id]);

  const filled = useMemo(() => tournamentInfoItems(saved).length, [saved]);
  if (!available) return null;

  const save = async () => {
    setSaving(true);
    try {
      const stored = await saveTournamentInfo(tournament.id, parseTournamentInfo(draft));
      setSaved(stored);
      setDraft({ ...stored });
      toast.success("Info saved", { description: "Players see it on the tournament's Overview tab." });
      void qc.invalidateQueries({ queryKey: ["tournament-route"] });
      void qc.invalidateQueries({ queryKey: ["tournaments"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save the info");
    } finally {
      setSaving(false);
    }
  };

  return (
    <CollapsibleSection
      title="Info for players"
      icon={<Info />}
      summary={filled ? `${filled} of ${TOURNAMENT_INFO_FIELDS.length} filled · shown on the Overview tab` : "Reporting time, rules, shuttle, dress code"}
    >
      <div className="space-y-4" data-testid="tournament-info-editor">
        <p className="text-xs text-muted-foreground">
          Everyone sees these on the{" "}
          <Link href={tournamentPath(tournament.id, "overview")} className="font-bold text-primary">
            Overview tab
          </Link>
          , signed out too. Leave a field empty to hide it. Phone numbers stay in Officials and the Schedule tab.
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {TOURNAMENT_INFO_FIELDS.map((f) => {
            const id = `tournament-info-${f.key}`;
            const value = draft[f.key] ?? "";
            return (
              <div key={f.key} className={f.multiline ? "sm:col-span-2" : undefined}>
                <label htmlFor={id} className={labelCls}>
                  {f.label}
                </label>
                {f.multiline ? (
                  <textarea
                    id={id}
                    value={value}
                    maxLength={f.max}
                    rows={f.key === "notes" ? 4 : 3}
                    placeholder={f.placeholder}
                    onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
                    className={inputCls}
                  />
                ) : (
                  <input
                    id={id}
                    type="text"
                    value={value}
                    maxLength={f.max}
                    placeholder={f.placeholder}
                    onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
                    className={inputCls}
                  />
                )}
                {value.length > f.max * 0.8 && (
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {value.length}/{f.max}
                  </p>
                )}
              </div>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {dirty && (
            <button
              type="button"
              disabled={saving}
              onClick={() => setDraft({ ...saved })}
              className="min-h-[40px] rounded-xl border border-border px-3 text-xs font-bold text-soft"
            >
              Undo changes
            </button>
          )}
          <button
            type="button"
            disabled={!dirty || saving}
            onClick={() => void save()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-black text-primary-foreground disabled:opacity-50"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />}
            Save info
          </button>
        </div>
      </div>
    </CollapsibleSection>
  );
}
