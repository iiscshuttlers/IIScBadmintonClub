/**
 * Club-wide feature on/off switches, stored in site_data `club_settings`
 * under the keys Settings used before (it showed them as "Public pages" and
 * "Push on Announcements"). Shown and flipped in System → Feature flags
 * (FeatureFlagsPanel); Settings writes only its own keys.
 *
 * Per-tournament switches (app registration, reminders) stay in each
 * tournament's Setup; maintenance mode is a site mode and stays in Settings.
 */
export interface FeatureFlagDef {
  key: "showTournamentStandings" | "showPlayerDirectory" | "matchAnnouncementPush";
  label: string;
  description: string;
  /** Value when the key has never been saved (same defaults Settings used). */
  defaultOn: boolean;
  /** Page to look at the feature. */
  viewHref?: string;
  /** False when nothing in the app reads this switch yet. */
  connected: boolean;
}

export const FEATURE_FLAGS: FeatureFlagDef[] = [
  {
    key: "showTournamentStandings",
    label: "Tournament standings page",
    description: "Members can open the /standings page. Admins can always see it.",
    defaultOn: false,
    viewHref: "/standings",
    connected: true,
  },
  {
    key: "showPlayerDirectory",
    label: "Player directory",
    description: "Show the searchable player directory on the Players page to everyone. Admins can always see it.",
    defaultOn: false,
    viewHref: "/players",
    connected: true,
  },
  {
    key: "matchAnnouncementPush",
    label: "Push on announcements",
    description: "Send a push notification when a new announcement is published.",
    defaultOn: true,
    connected: false,
  },
];

/** The club_settings keys this panel owns (Settings must not overwrite them). */
export const FEATURE_FLAG_KEYS: string[] = FEATURE_FLAGS.map((f) => f.key);

export type FlagValues = Record<FeatureFlagDef["key"], boolean>;

export function readFlagValues(settings: Record<string, unknown> | null | undefined): FlagValues {
  const out = {} as FlagValues;
  for (const f of FEATURE_FLAGS) {
    const v = settings?.[f.key];
    out[f.key] = typeof v === "boolean" ? v : f.defaultOn;
  }
  return out;
}
