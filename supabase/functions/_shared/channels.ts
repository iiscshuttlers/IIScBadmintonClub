/**
 * Android notification channels used by the edge functions. The app creates
 * these channels (client/src/hooks/usePushNotifications.ts); a push naming a
 * channel the installed app doesn't have yet lands in Android's fallback
 * channel, so keep these ids in step with the client.
 *
 * One rule, so the same kind of alert never arrives on two channels:
 * - matchAlerts: match reminders (own match and followed players/matches),
 *   call to court, "you're up next", schedule changes, lineup deadlines.
 *   High importance, so it pops up.
 * - news: announcements, organiser notices, live scores, Find & Lost, gallery,
 *   queued digests. Quieter.
 * - social: followers, buddies, achievements.
 */
export const ANDROID_CHANNELS = {
  matchAlerts: "match_alerts",
  news: "notify_whistle",
  social: "notify_victory",
} as const;

export type AndroidChannel = (typeof ANDROID_CHANNELS)[keyof typeof ANDROID_CHANNELS];

/**
 * The player preference that gates every match reminder, for players and
 * fans alike. The Settings page labels it "Match Reminders: Before your
 * matches, and when you're up next on court".
 */
export const MATCH_REMINDER_PREF = "pref_notify_smash" as const;
