import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Link2, Loader2 } from "lucide-react";
import { useConfirm } from "@/contexts/ConfirmContext";
import { PlayerSelect } from "@/components/ui/PlayerSelect";
import { planExactLinks, splitPairName, suggestMembers, type LinkableEntry, type Member } from "@/lib/entryLinking";
import { fetchEntryClaims, fetchLinkableMembers, linkEntry, rejectClaim, type EntryClaim } from "@/services/tournament/entryLinks";

/**
 * Organiser list of entries that aren't on an app account yet, with member
 * suggestions, players' "This is me" claims to approve, and one button for
 * every exact, unambiguous name. Linked players get match alerts and can
 * check in; the matching draw slots are linked in the same step.
 */

type Props = {
  tournamentId: string;
  entries: LinkableEntry[];
  isDoubles: (category: string) => boolean;
  onChanged: () => void | Promise<void>;
};

function errText(e: unknown): string {
  const msg = String((e as { message?: string })?.message ?? "");
  return /organisers can link|42501|permission/i.test(msg) ? "Only the tournament's organisers can link entries." : msg || "Couldn't link the entry";
}

export function LinkAccountsPanel({ tournamentId, entries, isDoubles, onChanged }: Props) {
  const { confirm } = useConfirm();
  const [members, setMembers] = useState<Member[]>([]);
  const [claims, setClaims] = useState<EntryClaim[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [picked, setPicked] = useState<Record<string, string>>({});

  const loadClaims = () => fetchEntryClaims(tournamentId).then(setClaims);
  useEffect(() => {
    fetchLinkableMembers().then(setMembers).catch(() => setMembers([]));
    void loadClaims();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tournamentId]);

  const unlinked = useMemo(
    () => entries.filter((e) => !e.player_id || (isDoubles(e.category) && !e.partner_id && splitPairName(e.display_name).length > 1)),
    [entries, isDoubles],
  );
  const plans = useMemo(() => planExactLinks(entries, members, isDoubles), [entries, members, isDoubles]);
  const nameOf = (id: string) => members.find((m) => m.id === id)?.full_name ?? "A player";
  const entryOf = (id: string) => entries.find((e) => e.id === id);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
      await onChanged();
      await loadClaims();
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(null);
    }
  };

  const link = (e: LinkableEntry, side: "player" | "partner", memberId: string, claimId?: string) =>
    run(`${e.id}:${side}`, async () => {
      const res = await linkEntry({
        participantId: e.id,
        playerId: side === "player" ? memberId : null,
        partnerId: side === "partner" ? memberId : null,
        claimId,
      });
      toast.success(`Linked ${nameOf(memberId)} to "${e.display_name}"`, {
        description: res.slots ? `${res.slots} draw slot${res.slots === 1 ? "" : "s"} updated too.` : undefined,
      });
    });

  const linkAll = async () => {
    const ok = await confirm({
      title: `Link ${plans.length} entr${plans.length === 1 ? "y" : "ies"}?`,
      description: "Each of these entries has exactly one member with the same name. Their draw slots are linked too, and the players are told.",
      confirmLabel: `Link ${plans.length}`,
    });
    if (!ok) return;
    await run("all", async () => {
      let done = 0;
      for (const p of plans) {
        await linkEntry({ participantId: p.entry.id, playerId: p.playerId, partnerId: p.partnerId });
        done++;
      }
      toast.success(`Linked ${done} entr${done === 1 ? "y" : "ies"} to app accounts`);
    });
  };

  if (unlinked.length === 0 && claims.length === 0) return null;
  const shown = showAll ? unlinked : unlinked.slice(0, 6);

  return (
    <section aria-label="Link app accounts" className="space-y-3 rounded-2xl border border-info/40 bg-card p-4 sm:p-5" data-testid="link-accounts">
      <div className="space-y-1">
        <h3 className="flex items-center gap-1.5 text-sm font-black text-foreground">
          <Link2 className="h-4 w-4 text-info" aria-hidden /> Link app accounts
        </h3>
        <p className="text-xs text-muted-foreground">
          {unlinked.length} of {entries.length} entries aren't on an app account, so those players get no match alerts and can't check in. Link each one to the right member.
        </p>
      </div>

      {claims.length > 0 && (
        <div className="space-y-2">
          <p className="text-[11px] font-black uppercase tracking-wider text-muted-foreground">Players asking to be linked ({claims.length})</p>
          <ul className="space-y-2">
            {claims.map((c) => {
              const e = entryOf(c.participant_id);
              if (!e) return null;
              return (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background/60 p-2.5">
                  <span className="min-w-0 text-[13px] text-foreground">
                    <strong>{nameOf(c.player_id)}</strong> says they are "{e.display_name}" ({e.category})
                  </span>
                  <span className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => void link(e, c.role, c.player_id, c.id)}
                      className="min-h-[40px] rounded-xl bg-primary px-3 text-xs font-black text-primary-foreground disabled:opacity-50"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => void run(`reject:${c.id}`, async () => { await rejectClaim(c.id); toast.success("Claim rejected"); })}
                      className="min-h-[40px] rounded-xl border border-border-strong px-3 text-xs font-bold text-soft disabled:opacity-50"
                    >
                      Reject
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {plans.length > 0 && (
        <button
          type="button"
          disabled={!!busy}
          onClick={() => void linkAll()}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground disabled:opacity-50"
        >
          {busy === "all" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          Link {plans.length} exact match{plans.length === 1 ? "" : "es"}
        </button>
      )}

      {unlinked.length > 0 && (
        <ul className="space-y-2">
          {shown.map((e) => {
            const doubles = isDoubles(e.category);
            const names = doubles ? splitPairName(e.display_name) : [e.display_name ?? ""];
            const sides: Array<{ side: "player" | "partner"; name: string }> = [];
            if (!e.player_id) sides.push({ side: "player", name: names[0] ?? "" });
            if (doubles && !e.partner_id && names[1]) sides.push({ side: "partner", name: names[1] });
            return (
              <li key={e.id} className="space-y-2 rounded-xl border border-border bg-background/60 p-2.5">
                <p className="text-[13px] font-black text-foreground">
                  {e.display_name || "Unnamed entry"} <span className="font-bold text-muted-foreground">· {e.category}</span>
                </p>
                {sides.map(({ side, name }) => {
                  const key = `${e.id}:${side}`;
                  const sugg = suggestMembers(name, members);
                  return (
                    <div key={side} className="space-y-1.5">
                      {doubles && <p className="text-[11px] font-bold text-muted-foreground">{name}</p>}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {sugg.map((s) => (
                          <button
                            key={s.member.id}
                            type="button"
                            disabled={!!busy}
                            onClick={() => void link(e, side, s.member.id)}
                            className="min-h-[40px] rounded-xl border border-primary/50 bg-primary/10 px-3 text-xs font-black text-primary disabled:opacity-50"
                          >
                            {busy === key ? "Linking…" : `Link ${s.member.full_name}`}
                          </button>
                        ))}
                        {sugg.length === 0 && <span className="text-xs text-muted-foreground">No member with a similar name.</span>}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <div className="min-w-0 flex-1">
                          <PlayerSelect
                            value={picked[key] ?? ""}
                            onChange={(v) => setPicked((p) => ({ ...p, [key]: v }))}
                            players={members}
                            placeholder="Or search for a member…"
                            className="w-full rounded-xl border border-border-strong bg-muted px-3 py-2 text-sm text-foreground"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={!picked[key] || !!busy}
                          onClick={() => picked[key] && void link(e, side, picked[key])}
                          className="min-h-[40px] shrink-0 rounded-xl border border-border-strong px-3 text-xs font-bold text-foreground disabled:opacity-50"
                        >
                          Link
                        </button>
                      </div>
                    </div>
                  );
                })}
              </li>
            );
          })}
        </ul>
      )}
      {unlinked.length > 6 && !showAll && (
        <button type="button" onClick={() => setShowAll(true)} className="text-xs font-bold text-primary">
          Show all {unlinked.length}
        </button>
      )}
    </section>
  );
}
