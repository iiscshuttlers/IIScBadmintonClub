/**
 * Who a "message one category" push reaches, and the ready-made messages
 * organisers start from (Send reminder sheet).
 */

export interface AudienceEntry {
  category: string | null;
  player_id: string | null;
  partner_id: string | null;
}

export interface AudienceMatch {
  category: string;
  player1_id: string | null;
  player2_id: string | null;
  player3_id: string | null;
  player4_id: string | null;
}

/**
 * Everyone entered in a category: entry players and partners, plus anyone
 * placed in its matches (draws can hold accounts the entry list doesn't).
 * `unlinked` counts entries with no app account, who won't get the message.
 */
export function categoryAudience(
  category: string,
  entries: AudienceEntry[],
  matches: AudienceMatch[],
): { recipients: string[]; unlinked: number } {
  const ids = new Set<string>();
  let unlinked = 0;
  for (const e of entries) {
    if (e.category !== category) continue;
    if (e.player_id) ids.add(e.player_id);
    else unlinked++;
    if (e.partner_id) ids.add(e.partner_id);
  }
  for (const m of matches) {
    if (m.category !== category) continue;
    for (const p of [m.player1_id, m.player2_id, m.player3_id, m.player4_id]) if (p) ids.add(p);
  }
  return { recipients: [...ids], unlinked };
}

export interface MessageTemplate {
  key: string;
  label: string;
  title: string;
  body: string;
}

/** Templates with the gaps in [brackets] for the organiser to fill in. */
export function messageTemplates(categoryLabel: string | null): MessageTemplate[] {
  const matches = categoryLabel ? `${categoryLabel} matches` : "Matches";
  return [
    {
      key: "starts",
      label: "Starts soon",
      title: `${categoryLabel ?? "Play"} starts soon`,
      body: `${matches} start at [time]. Please reach the venue 15 minutes early and check in on the app.`,
    },
    {
      key: "late",
      label: "Running late",
      title: "We're running late",
      body: `${matches} are running about [minutes] minutes behind. Your new match time is in the app.`,
    },
    {
      key: "court",
      label: "Court change",
      title: "Court change",
      body: `${matches} move to Court [number]. Check the app for your match.`,
    },
    {
      key: "break",
      label: "Break",
      title: "Short break",
      body: "Play stops until [time]. Please stay close by.",
    },
    {
      key: "results",
      label: "Results are up",
      title: `${categoryLabel ?? "Today's"} results are up`,
      body: "See the draw and results in the app.",
    },
  ];
}
