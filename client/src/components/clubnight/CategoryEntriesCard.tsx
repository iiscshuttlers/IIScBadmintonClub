import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Loader2, Shuffle, UserMinus, Users } from "lucide-react";
import { useConfirm } from "@/contexts/ConfirmContext";
import { isDoublesCategory } from "@/lib/registration/partners";
import {
  CLUB_NIGHT_CATEGORY_LABELS,
  categoryState,
  categoryStateText,
  entryName,
  isSoloDoublesEntry,
  pairSolos,
  seededRng,
  type ClubNightEntry,
  type SoloPairing,
} from "@/lib/clubNight";
import { removeClubNightEntry, savePairs } from "./clubNightActions";
import { cn } from "@/lib/utils";

const TONE: Record<string, string> = {
  ready: "bg-success/15 text-success",
  drawn: "bg-primary/15 text-primary",
  needs_pairs: "bg-warning/15 text-warning",
  too_few: "bg-muted text-muted-foreground",
};

/**
 * Who has joined one category, live. Doubles players who came alone can be
 * paired at random (the organiser sees the pairs and confirms) or taken out.
 */
export function CategoryEntriesCard({
  tournamentId,
  category,
  entries,
  drawn,
  onChanged,
}: {
  tournamentId: string;
  category: string;
  entries: ClubNightEntry[];
  drawn: boolean;
  onChanged: () => void;
}) {
  const { confirm } = useConfirm();
  const doubles = isDoublesCategory(category);
  const state = categoryState(entries, drawn);
  const solos = useMemo(() => entries.filter(isSoloDoublesEntry), [entries]);
  const [seed, setSeed] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // The proposal is recomputed from the seed, so "Shuffle again" is just a new seed.
  const proposal: SoloPairing<ClubNightEntry> | null = useMemo(
    () => (seed == null ? null : pairSolos(solos, category, seededRng(seed))),
    [seed, solos, category],
  );

  const confirmPairs = async () => {
    if (!proposal || proposal.pairs.length === 0) return;
    setBusy("pairs");
    try {
      const { saved, refused, duplicates } = await savePairs(tournamentId, category, proposal.pairs);
      if (saved) toast.success(`${saved} pair${saved === 1 ? "" : "s"} made. The players have been told who they're with.`);
      if (refused.length) toast.error(`Couldn't pair ${refused.join(", ")}.`);
      if (duplicates.length) {
        toast.warning(`${duplicates.join(", ")} still ${duplicates.length === 1 ? "has" : "have"} a separate solo entry`, {
          description: "They're paired, but their old entry couldn't be removed. Remove it in the Manager before the draw.",
          duration: 12000,
        });
      }
      setSeed(null);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Couldn't save the pairs");
    } finally {
      setBusy(null);
      onChanged();
    }
  };

  const remove = async (e: ClubNightEntry) => {
    const ok = await confirm({
      title: `Take ${entryName(e)} out of ${category}?`,
      description: "They have no partner for tonight's draw. They'll get a notice that their entry was removed.",
      confirmLabel: "Take out",
      confirmVariant: "danger",
    });
    if (!ok) return;
    setBusy(e.id);
    try {
      await removeClubNightEntry(e.id);
      toast.success(`${entryName(e)} taken out of ${category}`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Couldn't remove the entry");
    } finally {
      setBusy(null);
      onChanged();
    }
  };

  const leftoverIds = new Set((proposal?.leftover ?? []).map((l) => l.id));

  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-3 sm:p-4" aria-label={`${category} entries`}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-black text-foreground">
          <Users className="h-4 w-4 text-primary" aria-hidden />
          {CLUB_NIGHT_CATEGORY_LABELS[category] ?? category}
          <span className="font-bold text-muted-foreground">· {entries.length}</span>
        </h3>
        <span className={cn("rounded-full px-2.5 py-1 text-[11px] font-black", TONE[state.kind])}>{categoryStateText(state, doubles)}</span>
      </header>

      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nobody has joined yet.</p>
      ) : (
        <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {entries.map((e) => {
            const solo = isSoloDoublesEntry(e);
            return (
              <li key={e.id} className="flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-background/60 px-3 py-1.5">
                <span className="min-w-0 flex-1 truncate text-sm font-bold text-foreground">{entryName(e)}</span>
                {solo && <span className="shrink-0 rounded-full bg-warning/15 px-2 py-0.5 text-[10px] font-black text-warning">Alone</span>}
                {solo && !drawn && (seed == null || leftoverIds.has(e.id)) && (
                  <button
                    type="button"
                    onClick={() => void remove(e)}
                    disabled={!!busy}
                    aria-label={`Take ${entryName(e)} out of ${category}`}
                    className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-muted-foreground hover:text-danger disabled:opacity-50"
                  >
                    {busy === e.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <UserMinus className="h-4 w-4" aria-hidden />}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {/* Doubles players who joined alone */}
      {doubles && !drawn && solos.length >= 2 && seed == null && (
        <button
          type="button"
          onClick={() => setSeed((Date.now() % 2147483646) + 1)}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-primary/50 bg-primary/10 px-3 text-sm font-black text-primary sm:w-auto"
        >
          <Shuffle className="h-4 w-4" aria-hidden /> Pair the solo players ({solos.length})
        </button>
      )}

      {proposal && (
        <section className="space-y-2 rounded-xl border border-primary/40 bg-primary/5 p-3" aria-label="Proposed pairs">
          <p className="text-xs font-bold text-soft">
            Random pairs{category.toUpperCase() === "XD" ? " (a man with a woman where the profile says)" : ""}. Each pair goes on the first
            player's entry and the partner's separate solo entry is removed; both are told. Nothing is saved until you confirm.
          </p>
          {proposal.pairs.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nobody can be paired here.</p>
          ) : (
            <ol className="space-y-1">
              {proposal.pairs.map((p) => (
                <li key={p.a.id + p.b.id} className="rounded-lg bg-card px-3 py-2 text-sm font-bold text-foreground">
                  {entryName(p.a)} &amp; {entryName(p.b)}
                </li>
              ))}
            </ol>
          )}
          {proposal.leftover.length > 0 && (
            <p className="text-xs text-warning">
              Left without a partner: {proposal.leftover.map(entryName).join(", ")}. Take them out above, or find them a partner in the Manager.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void confirmPairs()}
              disabled={!!busy || proposal.pairs.length === 0}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground disabled:opacity-50"
            >
              {busy === "pairs" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Confirm {proposal.pairs.length} pair{proposal.pairs.length === 1 ? "" : "s"}
            </button>
            <button
              type="button"
              onClick={() => setSeed((s) => ((s ?? 1) * 48271) % 2147483647)}
              disabled={!!busy}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border-strong px-3 text-sm font-bold disabled:opacity-50"
            >
              <Shuffle className="h-4 w-4" aria-hidden /> Shuffle again
            </button>
            <button type="button" onClick={() => setSeed(null)} disabled={!!busy} className="min-h-[44px] rounded-xl px-3 text-sm font-bold text-muted-foreground">
              Cancel
            </button>
          </div>
        </section>
      )}
    </section>
  );
}
