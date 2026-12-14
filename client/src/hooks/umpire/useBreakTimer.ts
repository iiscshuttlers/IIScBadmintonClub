import { playTimerEndEffect } from "@/lib/umpire/umpireEffects";
import { useEffect, useRef } from "react";
import { useUmpireStore } from "@/store/umpireStore";

/** Break / interval countdown. The seconds live in the umpire store; the ticking interval lives here. */
export function useBreakTimer({
  breakSecondsLeft,
  setBreakSecondsLeft,
  setBreakTotalSeconds,
  setBreakLabel,
  setShowFullTimer,
}: {
  breakSecondsLeft: number | null;
  setBreakSecondsLeft: (seconds: number | null) => void;
  setBreakTotalSeconds: (seconds: number | null) => void;
  setBreakLabel: (label: string) => void;
  setShowFullTimer: (show: boolean) => void;
}) {
    // Break timer
    // breakSecondsLeft now in Zustand
    // breakLabel now in Zustand
    const breakIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  
    const startBreak = (seconds: number, label = "") => {
      if (breakIntervalRef.current) clearInterval(breakIntervalRef.current);
      setBreakLabel(label);
      setBreakSecondsLeft(seconds);
      setBreakTotalSeconds(seconds);
      setShowFullTimer(false);
      breakIntervalRef.current = setInterval(() => {
        const prev = useUmpireStore.getState().breakSecondsLeft;
        if (prev === null) {
          clearInterval(breakIntervalRef.current!);
          breakIntervalRef.current = null;
        } else {
          if (prev === 1) playTimerEndEffect();
          setBreakSecondsLeft(prev - 1);
        }
      }, 1000);
    };
  
    const endBreak = () => {
      if (breakIntervalRef.current) clearInterval(breakIntervalRef.current);
      breakIntervalRef.current = null;
      setBreakSecondsLeft(null);
      setBreakTotalSeconds(null);
      setBreakLabel("");
      setShowFullTimer(false);
    };
  
    useEffect(() => {
    if (breakSecondsLeft !== null && !breakIntervalRef.current) {
      breakIntervalRef.current = setInterval(() => {
        const prev = useUmpireStore.getState().breakSecondsLeft;
        if (prev === null) {
          clearInterval(breakIntervalRef.current!);
          breakIntervalRef.current = null;
        } else {
          if (prev === 1) playTimerEndEffect();
          setBreakSecondsLeft(prev - 1);
        }
      }, 1000);
    }
    return () => {
      if (breakIntervalRef.current) {
        clearInterval(breakIntervalRef.current);
        breakIntervalRef.current = null;
      }
    };
  }, [breakSecondsLeft]);

  return { startBreak, endBreak };
}
