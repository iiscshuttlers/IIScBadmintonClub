/**
 * Tournament info (tournaments.info, migration 20261222100000): structured
 * facts organisers fill in Settings and everyone sees on the Overview tab.
 *
 * parseTournamentInfo is the twin of SQL `tournament_info_clean`: known keys
 * only, trimmed, capped at the same lengths, empty ones dropped.
 */

export interface TournamentInfoField {
  key: TournamentInfoKey;
  label: string;
  /** Lower-case short name for lists ("reporting time, rules and more"). */
  short: string;
  placeholder: string;
  max: number;
  multiline: boolean;
}

export type TournamentInfoKey = "rules" | "shuttle" | "reporting" | "late_policy" | "dress_code" | "notes";
export type TournamentInfo = Partial<Record<TournamentInfoKey, string>>;

/** Display (and editor) order. Lengths match tournament_info_clean. */
export const TOURNAMENT_INFO_FIELDS: readonly TournamentInfoField[] = [
  {
    key: "reporting",
    label: "Reporting time",
    short: "reporting time",
    placeholder: "e.g. Report at the desk 30 minutes before your first match",
    max: 300,
    multiline: false,
  },
  {
    key: "rules",
    label: "Playing rules and scoring",
    short: "rules",
    placeholder: "e.g. Best of 3 games to 21, rally scoring. Finals: best of 3, capped at 30.",
    max: 1000,
    multiline: true,
  },
  {
    key: "shuttle",
    label: "Shuttle",
    short: "shuttle",
    placeholder: "e.g. Yonex Mavis 350 (nylon); feather shuttles from the semi-finals",
    max: 300,
    multiline: false,
  },
  {
    key: "late_policy",
    label: "Late arrival and no-shows",
    short: "late policy",
    placeholder: "e.g. 10 minutes late loses the first game; 15 minutes is a walkover",
    max: 600,
    multiline: true,
  },
  {
    key: "dress_code",
    label: "Dress code",
    short: "dress code",
    placeholder: "e.g. Sports wear and non-marking shoes",
    max: 300,
    multiline: false,
  },
  {
    key: "notes",
    label: "Other notes",
    short: "notes",
    placeholder: "Anything else players should know",
    max: 2000,
    multiline: true,
  },
];

/** Known keys only, trimmed, capped, empty ones dropped. Accepts a JSON string too. */
export function parseTournamentInfo(raw: unknown): TournamentInfo {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return {};
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const src = value as Record<string, unknown>;
  const out: TournamentInfo = {};
  for (const f of TOURNAMENT_INFO_FIELDS) {
    const v = src[f.key];
    if (typeof v !== "string") continue;
    const text = v.trim().slice(0, f.max).trim();
    if (text) out[f.key] = text;
  }
  return out;
}

export interface TournamentInfoItem {
  key: TournamentInfoKey;
  label: string;
  short: string;
  value: string;
}

/** Filled fields in display order. */
export function tournamentInfoItems(raw: unknown): TournamentInfoItem[] {
  const info = parseTournamentInfo(raw);
  return TOURNAMENT_INFO_FIELDS.filter((f) => info[f.key]).map((f) => ({ key: f.key, label: f.label, short: f.short, value: info[f.key]! }));
}

export function hasTournamentInfo(raw: unknown): boolean {
  return tournamentInfoItems(raw).length > 0;
}

/**
 * Short list of what's filled, for "you're in" messages:
 * "reporting time, rules and more". Null when nothing is filled.
 */
export function tournamentInfoTeaser(raw: unknown, max = 2): string | null {
  const labels = tournamentInfoItems(raw).map((i) => i.short);
  if (labels.length === 0) return null;
  if (labels.length <= max) {
    return labels.length === 1 ? labels[0] : `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
  }
  return `${labels.slice(0, max).join(", ")} and more`;
}

/** Same content after cleaning (whitespace and empty fields don't count as changes). */
export function sameTournamentInfo(a: unknown, b: unknown): boolean {
  const x = parseTournamentInfo(a);
  const y = parseTournamentInfo(b);
  return TOURNAMENT_INFO_FIELDS.every((f) => (x[f.key] ?? "") === (y[f.key] ?? ""));
}
