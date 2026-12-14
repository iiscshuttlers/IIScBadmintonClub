import { useCallback, useEffect, useRef } from "react";
import { Capacitor } from "@capacitor/core";
import { StatusBar } from "@capacitor/status-bar";
import { useHistoryStep } from "@/hooks/useHistoryStep";

export const FULLSCREEN_PREF_KEY = "umpire_fullscreen_scoring";

type OrientationLike = { lock?: (o: string) => Promise<void>; unlock?: () => void };

function readPref(): boolean {
  try {
    return localStorage.getItem(FULLSCREEN_PREF_KEY) === "1";
  } catch {
    return false;
  }
}

function writePref(on: boolean) {
  try {
    localStorage.setItem(FULLSCREEN_PREF_KEY, on ? "1" : "0");
  } catch {
    /* intentional: localStorage unavailable */
  }
}

/** Ask the browser for real full screen and a landscape lock. Both are best effort. */
async function enterSystemFullScreen() {
  try {
    const el = document.documentElement as HTMLElement & { requestFullscreen?: (o?: object) => Promise<void> };
    if (!document.fullscreenElement && el.requestFullscreen) {
      await el.requestFullscreen({ navigationUI: "hide" });
    }
  } catch {
    /* not allowed here (no gesture, WebView): the in-page layout still fills the screen */
  }
  try {
    await (screen.orientation as unknown as OrientationLike | undefined)?.lock?.("landscape");
  } catch {
    /* orientation lock needs full screen on most browsers: the layout adapts to portrait */
  }
  if (Capacitor.isNativePlatform()) await StatusBar.hide().catch(() => {});
}

async function exitSystemFullScreen() {
  try {
    (screen.orientation as unknown as OrientationLike | undefined)?.unlock?.();
  } catch {
    /* ignore */
  }
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
  } catch {
    /* ignore */
  }
  if (Capacitor.isNativePlatform()) await StatusBar.show().catch(() => {});
}

/**
 * The optional full-screen scoring layout (two big tap halves, landscape
 * when the device allows it).
 *
 * - Off by default. The umpire turns it on from the scoring screen; the choice
 *   is remembered on this device and used for the next match in play.
 * - It is a history step (lib back-navigation rule): the phone's Back key and
 *   the browser's Back leave full screen before they leave the match.
 * - Browser full screen, the landscape lock and the hidden status bar are
 *   extras: where they are refused, the in-page layout still covers the screen
 *   and works in portrait too.
 */
export function useFullScreenScoring(playing: boolean) {
  const step = useHistoryStep<boolean>("umpireFullScreen", false, (on) => (on ? false : undefined));
  const isOn = step.value && playing;
  const autoTried = useRef(false);

  const enter = useCallback(() => {
    writePref(true);
    if (!step.value) step.go(true);
    void enterSystemFullScreen();
  }, [step]);

  const exit = useCallback(() => {
    writePref(false);
    void exitSystemFullScreen();
    if (step.value && !step.back()) step.go(false, { replace: true });
  }, [step]);

  // Remembered choice: open the next match in play straight in full screen.
  useEffect(() => {
    if (!playing || autoTried.current) return;
    autoTried.current = true;
    if (readPref() && !step.value) {
      step.go(true);
      void enterSystemFullScreen();
    }
  }, [playing, step]);

  // Leaving the layout any other way (Back key, match finished) undoes the system extras.
  useEffect(() => {
    if (!isOn) void exitSystemFullScreen();
  }, [isOn]);
  useEffect(() => () => { void exitSystemFullScreen(); }, []);

  return { isOn, enter, exit, toggle: isOn ? exit : enter };
}
