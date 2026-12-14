/**
 * Partner board: at the top of a tournament's Players tab while doubles
 * entries are open. Lists the players who entered alone and are looking for a
 * partner, each with "Ask to partner" (the same request_partner RPC as "Ask"
 * in My entry), and tells the viewer how to get on the board themselves.
 * Rules live in partnerBoardRules.ts.
 */
import { useMemo } from "react";
import { Link } from "wouter";
import { toast } from "sonner";
import { Check, Loader2, UserPlus, Users } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useMyRegistration, useRegistrationMutation } from "@/hooks/useRegistration";
import { requestPartner } from "@/services/tournament/registrationEntries";
import { categoryLabel, refusalText } from "@/components/registration/registrationText";
import { offerAlertsAfterFollow } from "@/components/notifications/AlertsNudge";
import { myEntryPath, tournamentPath } from "@/lib/tournamentRoutes";
import { rememberReturnUrl } from "@/lib/returnUrl";
import { getDepartmentAcronym } from "@/data/departments";
import type { RegistrationWindow } from "@/lib/registration/window";
import type { EntryRowData, RegistrationTournament, RpcStatus } from "@/types/registration";
import { buildPartnerBoard, type BoardPlayer, type BoardSection } from "./partnerBoardRules";

interface Props {
  tournament: RegistrationTournament;
  /** The tournament's categories in display order. */
  categories: string[];
  rows: EntryRowData[] | null | undefined;
  windows: Record<string, RegistrationWindow>;
  /** The Players tab's per-category visibility rule. */
  isVisible: (category: string) => boolean;
  /** Department by participant id (from the players list), when known. */
  departmentOf?: (participantId: string) => string | null | undefined;
}

const askBtn = "inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-black transition disabled:opacity-50";

export function PartnerBoard({ tournament: t, categories, rows, windows, isVisible, departmentOf }: Props) {
  const { profile } = useAuth();
  const meId = profile?.id ?? null;
  const { data: mine } = useMyRegistration(t, meId);
  const ask = useRegistrationMutation(t.id, (a: { category: string; to: BoardPlayer }) => requestPartner(t.id, a.category, a.to.playerId));

  const sections = useMemo(
    () =>
      buildPartnerBoard({
        categories,
        rows: Array.isArray(rows) ? rows : [],
        windows,
        isVisible,
        meId,
        myGender: profile?.gender ?? null,
        ignoreGenderRules: t.ignore_gender_rules,
        requests: mine?.requests,
        waitlistedCategories: (mine?.waitlist ?? [])
          .filter((w) => !!meId && (w.player_id === meId || w.partner_id === meId))
          .map((w) => w.category),
      }),
    // isVisible is recreated each render by the parent; its inputs are windows and rows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [categories, rows, windows, meId, profile?.gender, t.ignore_gender_rules, mine],
  );

  if (sections.length === 0) return null;

  const withPlayers = sections.filter((s) => s.players.length > 0);
  const empty = sections.filter((s) => s.players.length === 0);
  const signedOut = !meId;

  const sendAsk = (category: string, to: BoardPlayer) =>
    ask.mutate(
      { category, to },
      {
        onSuccess: (res: RpcStatus) => {
          if (res?.status === "requested") {
            void offerAlertsAfterFollow(`Asked ${to.name}. You'll get a notification when they answer.`);
          } else if (res?.status === "already_requested") {
            toast.info(`You've already asked ${to.name}.`);
          } else if (res?.status === "unchanged") {
            toast.info(`You and ${to.name} are already partners.`);
          } else {
            toast.error(refusalText(res?.reason));
          }
        },
        onError: (e) => toast.error(e instanceof Error ? e.message : "Couldn't send your request"),
      },
    );

  return (
    <section aria-labelledby="partner-board-title" className="rounded-3xl border border-info/30 bg-info/5 p-4" data-testid="partner-board">
      <h3 id="partner-board-title" className="flex items-center gap-2 text-base font-black text-foreground">
        <Users className="h-5 w-5 shrink-0 text-info" aria-hidden /> Partner board
      </h3>
      <p className="mt-0.5 text-xs text-muted-foreground">
        {withPlayers.length > 0
          ? "These players entered on their own and want a doubles partner. Ask one; they answer from their entry."
          : "Players who enter on their own and want a doubles partner show up here."}
      </p>

      {withPlayers.map((s) => (
        <div key={s.category} className="mt-3" data-testid={`partner-board-${s.category}`}>
          <h4 className="text-sm font-black text-foreground">
            {categoryLabel(s.category)}
            <span className="ml-1.5 text-xs font-bold text-muted-foreground">· {s.players.length} looking</span>
          </h4>
          <ul className="mt-1.5 divide-y divide-border rounded-2xl border border-border bg-card">
            {s.players.map((p) => {
              const dept = departmentOf?.(p.participantId);
              const busy = ask.isPending && ask.variables?.to.playerId === p.playerId && ask.variables?.category === s.category;
              return (
                <li key={p.participantId} className="flex items-center justify-between gap-2 py-1 pl-3 pr-1.5">
                  <div className="min-w-0 py-1">
                    <span className="block truncate text-sm font-bold text-foreground">{p.name}</span>
                    {dept && <span className="block truncate text-[11px] font-semibold text-muted-foreground">{getDepartmentAcronym(dept)}</span>}
                  </div>
                  {p.ask === "can_ask" && (
                    <button
                      type="button"
                      disabled={ask.isPending}
                      onClick={() => sendAsk(s.category, p)}
                      className={`${askBtn} border border-primary/50 bg-primary/10 text-primary hover:bg-primary/15`}
                    >
                      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <UserPlus className="h-3.5 w-3.5" aria-hidden />}
                      Ask to partner
                    </button>
                  )}
                  {p.ask === "asked" && (
                    <span className={`${askBtn} text-success`}>
                      <Check className="h-3.5 w-3.5" aria-hidden /> Asked
                    </span>
                  )}
                  {p.ask === "asked_you" && (
                    <Link href={myEntryPath(t.id, s.category)} className={`${askBtn} bg-primary text-primary-foreground`}>
                      Asked you · Answer
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
          <ViewerHint section={s} tournamentId={t.id} />
        </div>
      ))}

      {empty.length > 0 && (
        <div className="mt-3 space-y-1">
          {withPlayers.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Nobody is looking in {empty.map((s) => categoryLabel(s.category)).join(", ")} yet.
            </p>
          )}
          {empty.map((s) => (
            <ViewerHint key={s.category} section={s} tournamentId={t.id} withCategory />
          ))}
        </div>
      )}

      {signedOut && (
        <Link
          href="/join"
          onClick={() => rememberReturnUrl(tournamentPath(t.id, "players"))}
          className="mt-3 inline-flex min-h-[44px] items-center rounded-xl bg-primary px-4 text-xs font-black text-primary-foreground"
        >
          Sign in to ask
        </Link>
      )}
    </section>
  );
}

/** How the viewer gets on the board in this category. */
function ViewerHint({ section: s, tournamentId, withCategory = false }: { section: BoardSection; tournamentId: string; withCategory?: boolean }) {
  const where = withCategory ? ` in ${categoryLabel(s.category)}` : "";
  const link = (label: string) => (
    <Link href={myEntryPath(tournamentId, s.category)} className="inline-flex min-h-[44px] items-center font-black text-primary">
      {label}
    </Link>
  );
  if (s.viewer === "not_entered") {
    return (
      <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        <span>No partner yet{where}? Enter on your own and you'll show up here.</span>
        {link("Enter alone")}
      </p>
    );
  }
  if (s.viewer === "alone_hidden") {
    return (
      <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        <span>You're entered without a partner{where}. Turn on "Looking for a partner" to show up here.</span>
        {link("My entry")}
      </p>
    );
  }
  if (s.viewer === "alone_looking") {
    return <p className="mt-1.5 text-xs text-muted-foreground">You're on the board{where}: others can ask you too.</p>;
  }
  return null;
}
