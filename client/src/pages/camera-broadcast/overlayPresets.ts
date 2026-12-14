import { type ThemeColorToken } from "@/lib/themeColors";

// Scoreboard overlay colours are theme tokens, so the overlay follows the user's theme.
// The chosen token (not a colour) is saved; older saved colours fall back to the default.
export type OverlaySwatch = { label: string; value: ThemeColorToken; bg: string };
export const SCORE_COLOR_PRESETS: OverlaySwatch[] = [
  { label: "Amber Gold", value: "warning", bg: "bg-warning" },
  { label: "Electric Cyan", value: "info", bg: "bg-info" },
  { label: "Neon Pink", value: "danger", bg: "bg-danger" },
  { label: "Pure White", value: "foreground", bg: "bg-foreground" },
  { label: "Emerald Green", value: "success", bg: "bg-success" },
];
export const SERVER_DOT_PRESETS: OverlaySwatch[] = [
  { label: "Electric Gold", value: "warning", bg: "bg-warning" },
  { label: "Vibrant Cyan", value: "info", bg: "bg-info" },
  { label: "Electric Violet", value: "individual", bg: "bg-individual" },
  { label: "Bright Red", value: "danger", bg: "bg-danger" },
];
export type OverlayGlass = { label: string; value: string; token: ThemeColorToken; alpha: number };
export const CARD_BG_PRESETS: OverlayGlass[] = [
  { label: "Fully Transparent", value: "transparent", token: "card", alpha: 0 },
  { label: "Midnight Blue Glass", value: "card-glass", token: "card", alpha: 0.4 },
  { label: "Neon Purple Tint", value: "violet-tint", token: "individual", alpha: 0.4 },
  { label: "Deep Onyx Fade", value: "deep-fade", token: "background", alpha: 0.4 },
];
export const CARD_BG_DEFAULT: OverlayGlass = { label: "Default", value: "default", token: "card", alpha: 0.82 };
export const savedOverlayToken = (key: string, presets: OverlaySwatch[]): ThemeColorToken => {
  const saved = localStorage.getItem(key);
  return presets.find((p) => p.value === saved)?.value ?? presets[0].value;
};
