/**
 * Partner board rules (pure): who shows up, per doubles category, as
 * "entered alone and looking for a partner", and what the viewer can do.
 *
 * - Only doubles categories that are taking entries (open / closing soon) and
 *   that the board may show (lib/registration/visibility partnerBoardVisible:
 *   like the Players tab, except after_close / after_draw categories show
 *   their looking players while entries are open).
 * - A player shows when their entry has no partner and looking_for_partner is
 *   on. Guests can't be asked (request_partner refuses them), so they don't.
 * - Viewers who already have a partner in a category, or who can't play it
 *   (gender rules), don't get that category.
 * - Asking goes through request_partner, like "Ask" in My entry's picker.
 */
import { genderCheck, isDoublesCategory, type Gender } from "@/lib/registration/partners";
import type { RegistrationWindow } from "@/lib/registration/window";
import type { EntryRowData, PartnerRequest } from "@/types/registration";

/** Where the viewer stands in a category. */
export type BoardViewer = "signed_out" | "not_entered" | "waitlisted" | "alone_hidden" | "alone_looking";

/** What the viewer can do about one player. */
export type BoardAsk = "can_ask" | "asked" | "asked_you" | "none";

export interface BoardPlayer {
  participantId: string;
  playerId: string;
  name: string;
  ask: BoardAsk;
}

export interface BoardSection {
  category: string;
  viewer: BoardViewer;
  players: BoardPlayer[];
}

const asGender = (g: string | null | undefined): Gender => (g === "Male" || g === "Female" ? g : null);

export function buildPartnerBoard(args: {
  categories: string[];
  rows: EntryRowData[];
  windows: Record<string, RegistrationWindow | undefined>;
  isVisible: (category: string) => boolean;
  meId: string | null | undefined;
  myGender?: string | null;
  ignoreGenderRules?: boolean | null;
  requests?: PartnerRequest[];
  waitlistedCategories?: string[];
}): BoardSection[] {
  const me = args.meId ?? null;
  const ignore = !!args.ignoreGenderRules;
  const myGender = asGender(args.myGender);
  const requests = Array.isArray(args.requests) ? args.requests : [];
  const rows = Array.isArray(args.rows) ? args.rows : [];
  const out: BoardSection[] = [];

  for (const category of [...new Set(args.categories)]) {
    if (!isDoublesCategory(category)) continue;
    if (!args.windows[category]?.canEdit) continue;
    if (!args.isVisible(category)) continue;
    if (me && genderCheck(category, myGender, undefined, ignore) === "mismatch") continue;

    const inCat = rows.filter((r) => r.category === category);
    const mine = me ? inCat.find((r) => r.player_id === me || r.partner_id === me) : undefined;
    if (mine && mine.player_id && mine.partner_id) continue; // already has a partner here

    const viewer: BoardViewer = !me
      ? "signed_out"
      : mine
        ? mine.looking_for_partner ? "alone_looking" : "alone_hidden"
        : (args.waitlistedCategories ?? []).includes(category) ? "waitlisted" : "not_entered";

    const pending = (from: string, to: string) =>
      requests.some((q) => q.category === category && q.status === "pending" && q.from_player_id === from && q.to_player_id === to);

    const players: BoardPlayer[] = inCat
      .filter((r) => r.looking_for_partner && !!r.player_id && !r.partner_id && r.player_id !== me && !r.player?.is_guest)
      .filter((r) => !me || genderCheck(category, myGender, asGender(r.player?.gender), ignore) !== "mismatch")
      .map((r) => {
        const id = r.player_id as string;
        const ask: BoardAsk = !me ? "none" : pending(me, id) ? "asked" : pending(id, me) ? "asked_you" : "can_ask";
        return { participantId: r.id, playerId: id, name: (r.player?.full_name || r.display_name || "A player").trim(), ask };
      })
      .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));

    // Nothing to show and nothing for the viewer to do: leave the category out.
    if (players.length === 0 && viewer !== "not_entered" && viewer !== "alone_hidden") continue;
    out.push({ category, viewer, players });
  }
  return out;
}
