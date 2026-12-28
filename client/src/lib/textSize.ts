import { useSyncExternalStore } from "react";

/**
 * Text size (Settings → Display, and the App Preferences dialog).
 *
 * The choice is kept per device in localStorage, like the theme, and works by
 * scaling the root font size: `html { font-size: calc(15px * var(--text-scale)) }`
 * in index.css, so every rem-based size (Tailwind's text-*, spacing, icons)
 * grows together. The small fixed-pixel labels (`text-[10px]` and friends)
 * scale through rules in index.css that only apply while
 * `<html data-text-scaled>` is set.
 *
 * Screens sized for a TV, projector or paper (the /tv… scoreboards, a
 * tournament's venue board, prize ceremony and print page) ignore the setting:
 * they fit themselves to the screen or the page, and text would overflow.
 *
 * client/index.html has a boot script that applies the saved size before the
 * first paint (no jump). Keep its scale list and screen patterns in sync.
 */

export type TextSizeId = "normal" | "large" | "xlarge";

export interface TextSizeMeta {
  id: TextSizeId;
  label: string;
  /** Multiplier of the app's base font size. */
  scale: number;
}

export const TEXT_SIZES: readonly TextSizeMeta[] = [
  { id: "normal", label: "Normal", scale: 1 },
  { id: "large", label: "Large", scale: 1.125 },
  { id: "xlarge", label: "Extra large", scale: 1.25 },
] as const;

export const DEFAULT_TEXT_SIZE: TextSizeId = "normal";
export const TEXT_SIZE_STORAGE_KEY = "app-text-size";
export const TEXT_SIZE_CHANGE_EVENT = "app-text-size-change";

export function isTextSizeId(value: unknown): value is TextSizeId {
  return typeof value === "string" && TEXT_SIZES.some((s) => s.id === value);
}

export function textSizeScale(id: TextSizeId): number {
  return TEXT_SIZES.find((s) => s.id === id)?.scale ?? 1;
}

export function readStoredTextSize(): TextSizeId {
  try {
    const saved = localStorage.getItem(TEXT_SIZE_STORAGE_KEY);
    if (isTextSizeId(saved)) return saved;
  } catch {
    /* storage blocked: default size */
  }
  return DEFAULT_TEXT_SIZE;
}

/** The app path without the site's base ("/IIScBadmintonClub/tv" → "/tv"). */
export function appPath(pathname: string, base: string = import.meta.env.BASE_URL ?? "/"): string {
  const prefix = base.startsWith("/") ? base.replace(/\/+$/, "") : "";
  if (prefix && (pathname === prefix || pathname.startsWith(`${prefix}/`))) {
    return pathname.slice(prefix.length) || "/";
  }
  return pathname || "/";
}

const FIXED_SIZE_SCREENS = [/^\/tv(\/|$)/, /^\/tournaments\/[^/]+\/(venue|scoreboard|ceremony|print)\/?$/];

/** TV, venue, ceremony and print screens size themselves to the display: text size doesn't apply. */
export function isFixedSizeScreen(pathname: string, base?: string): boolean {
  const path = appPath(pathname, base);
  return FIXED_SIZE_SCREENS.some((re) => re.test(path));
}

/** Sets (or clears) the scale on `<html>` for this size on this screen. */
export function applyTextSize(id: TextSizeId, pathname: string, root: HTMLElement = document.documentElement, base?: string): void {
  root.setAttribute("data-text-size", id);
  const scale = textSizeScale(id);
  if (scale !== 1 && !isFixedSizeScreen(pathname, base)) {
    root.style.setProperty("--text-scale", String(scale));
    root.setAttribute("data-text-scaled", "");
  } else {
    root.style.removeProperty("--text-scale");
    root.removeAttribute("data-text-scaled");
  }
}

let current: TextSizeId | null = null;

function currentSize(): TextSizeId {
  if (current === null) current = readStoredTextSize();
  return current;
}

/** Saves the choice on this device and applies it at once. */
export function setTextSize(id: TextSizeId, win: Window = window): void {
  current = id;
  try {
    if (id === DEFAULT_TEXT_SIZE) win.localStorage.removeItem(TEXT_SIZE_STORAGE_KEY);
    else win.localStorage.setItem(TEXT_SIZE_STORAGE_KEY, id);
  } catch {
    /* storage blocked: applies for this visit only */
  }
  applyTextSize(id, win.location.pathname, win.document.documentElement);
  win.dispatchEvent(new CustomEvent(TEXT_SIZE_CHANGE_EVENT, { detail: { id } }));
}

let uninstall: (() => void) | null = null;

/**
 * Applies the saved size and keeps it right while moving between screens
 * (wouter dispatches pushState / replaceState events) and when another tab
 * changes it. Call once, before the router renders. Returns an uninstaller.
 */
export function installTextSize(win: Window = window): () => void {
  if (uninstall) return uninstall;
  current = readStoredTextSize();
  const reapply = () => applyTextSize(currentSize(), win.location.pathname, win.document.documentElement);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== null && e.key !== TEXT_SIZE_STORAGE_KEY) return;
    current = readStoredTextSize();
    reapply();
    win.dispatchEvent(new CustomEvent(TEXT_SIZE_CHANGE_EVENT, { detail: { id: current } }));
  };
  const navEvents = ["popstate", "pushState", "replaceState", "hashchange"];
  navEvents.forEach((type) => win.addEventListener(type, reapply));
  win.addEventListener("storage", onStorage);
  reapply();
  uninstall = () => {
    navEvents.forEach((type) => win.removeEventListener(type, reapply));
    win.removeEventListener("storage", onStorage);
    uninstall = null;
    current = null;
  };
  return uninstall;
}

function subscribe(callback: () => void): () => void {
  window.addEventListener(TEXT_SIZE_CHANGE_EVENT, callback);
  return () => window.removeEventListener(TEXT_SIZE_CHANGE_EVENT, callback);
}

/** The current text size and a setter, for pickers. */
export function useTextSize(): [TextSizeId, (id: TextSizeId) => void] {
  const id = useSyncExternalStore(subscribe, currentSize, () => DEFAULT_TEXT_SIZE);
  return [id, setTextSize];
}
