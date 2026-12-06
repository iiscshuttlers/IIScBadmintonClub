/**
 * Gold / silver / bronze for the top three places in any ranked list, so every
 * leaderboard marks 1st–3rd the same way in every theme.
 */
const FILL = [
  "bg-gold text-gold-foreground",
  "bg-silver text-silver-foreground",
  "bg-bronze text-bronze-foreground",
] as const;

const TEXT = ["text-gold", "text-silver", "text-bronze"] as const;

/** Filled marker classes for a 0-based rank; `fallback` for 4th and below. */
export function medalFill(index: number, fallback = "bg-muted text-muted-foreground"): string {
  return index >= 0 && index < FILL.length ? FILL[index] : fallback;
}

/** Text colour for a 0-based rank number; `fallback` for 4th and below. */
export function medalText(index: number, fallback = "text-faint"): string {
  return index >= 0 && index < TEXT.length ? TEXT[index] : fallback;
}
