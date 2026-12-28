/**
 * "Draw unseeded players at random" for one category (Participants tab).
 *
 * The published seeds keep their places; every other entry is drawn by lot:
 * the server logs the list and makes the draw number, the app shuffles with
 * it (lib/fairDraw.ts) and the server saves the new seeds after re-running the
 * same shuffle. Every attempt stays on the public record ("Check the draw" on
 * the tournament's Draw tab). Hidden until migration 20261222120000 is applied.
 */
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { toast } from "sonner";
import { Dices } from "lucide-react";
import { useConfirm } from "@/contexts/ConfirmContext";
import { drawCountText, planRandomDraw, type RandomDrawProblem } from "@/lib/fairDraw";
import { tournamentPath } from "@/lib/tournamentRoutes";
import { drawRecordsKey, drawRefusalText, fetchDrawRecords, runRandomDraw } from "@/services/tournament/drawRecords";
import type { Participant } from "@/types/tournament";

/** Why the button is off, from the tab's own state. */
export type RandomDrawBlock = "preview" | "manual" | null | undefined;

const PROBLEM_TEXT: Record<RandomDrawProblem, string> = {
  too_few: "Needs at least two unseeded entries.",
  seeds_missing: "Some entries have no seed number: press Save Seeds first.",
  seeds_repeated: "Two entries share a seed number: give each its own and Save Seeds first.",
};

const BLOCK_TEXT: Record<"preview" | "manual", string> = {
  preview: "Save or discard the suggested seeds first.",
  manual: "Manual draw order places entries by sign-up time, not seeds, so there is nothing to draw.",
};

/** The one-line explanation under the button. */
export function randomDrawHint(fixedSeeds: number, movable: number, problem: RandomDrawProblem | null, block: RandomDrawBlock): string {
  if (block) return BLOCK_TEXT[block];
  if (problem) return PROBLEM_TEXT[problem];
  const seeds = fixedSeeds === 0 ? "No published seeds here" : `The top ${fixedSeeds} seeds stay where they are`;
  return `${seeds}; the other ${movable} entries are drawn by lot and anyone can check it.`;
}

export function RandomDrawAction({
  tournamentId,
  category,
  entries,
  blockedReason,
  onSaved,
}: {
  tournamentId: string;
  category: string;
  entries: Participant[];
  blockedReason?: RandomDrawBlock;
  onSaved: () => unknown;
}) {
  const qc = useQueryClient();
  const { confirm } = useConfirm();
  const [busy, setBusy] = useState(false);
  const { data } = useQuery({
    queryKey: drawRecordsKey(tournamentId),
    queryFn: () => fetchDrawRecords(tournamentId),
    staleTime: 30_000,
  });

  const plan = useMemo(
    () =>
      planRandomDraw(
        entries.map((p) => ({ id: p.id, seed: p.seed, displayName: p.display_name, playerId: p.player_id, createdAt: p.created_at })),
      ),
    [entries],
  );

  if (!data?.available) return null;
  const records = (Array.isArray(data.records) ? data.records : []).filter((r) => r.category === category);
  const attempts = records.length;
  const disabled = busy || !!blockedReason || !!plan.problem;

  const draw = async () => {
    const ok = await confirm({
      title: `Draw ${category}'s unseeded entries at random?`,
      description:
        `The server picks a random number and records it with these ${plan.movable.length} entries in their current order. ` +
        `The app shuffles them with that number and saves their new seed numbers (${plan.positions[0]}–${plan.positions[plan.positions.length - 1]}). ` +
        `Anyone can re-run it from the tournament's Draw tab.` +
        (attempts > 0 ? ` ${category} was already ${drawCountText(attempts)}; every attempt stays on the record.` : ""),
      confirmLabel: "Draw now",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await runRandomDraw(tournamentId, category, plan.movable.map((m) => m.id));
      if (res.status === "refused") {
        toast.error(drawRefusalText(res.reason));
        return;
      }
      toast.success(`${category} drawn at random (attempt ${res.attempt}, draw number ${res.drawNumber}).`);
      if (res.hasDraw) toast.info("The bracket was made before this draw: press Generate Bracket to rebuild it with the new seeds.");
      await onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The draw couldn't be made.");
    } finally {
      setBusy(false);
      void qc.invalidateQueries({ queryKey: drawRecordsKey(tournamentId) });
    }
  };

  return (
    <div className="flex flex-col gap-1.5 pt-2 border-t border-border" data-testid={`random-draw-${category}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => void draw()}
          disabled={disabled}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-border-strong text-foreground hover:bg-muted text-xs font-black transition disabled:opacity-50"
        >
          <Dices className="w-3.5 h-3.5" aria-hidden /> {busy ? "Drawing…" : "Draw unseeded players at random"}
        </button>
        {attempts > 0 && (
          <Link href={tournamentPath(tournamentId, "draw")} className="text-[11px] font-bold text-primary hover:underline">
            {category} {drawCountText(attempts)} · Check the draw
          </Link>
        )}
      </div>
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        {randomDrawHint(plan.fixedSeeds, plan.movable.length, plan.problem, blockedReason)}
      </p>
    </div>
  );
}
