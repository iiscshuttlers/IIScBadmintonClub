import type { BwfMatchState } from "@/types/umpire";
import { useEffect, useRef } from "react";
import { useUmpireStore } from "@/store/umpireStore";
import { supabase } from "@/lib/supabase";

/**
 * While a match is open: pick up takeover requests from the live broadcast,
 * and warn before the page unloads with an unrecorded result.
 *
 * `onRemoteChange` sees every change to this match's live snapshot first
 * (scorer handover); returning true skips the default handling.
 */
export function useLiveMatchGuards({
  match,
  userId,
  setMatch,
  hasSaved,
  onRemoteChange,
}: {
  match: BwfMatchState;
  userId: string;
  setMatch: (match: BwfMatchState | null) => void;
  hasSaved: boolean;
  onRemoteChange?: (remote: BwfMatchState, local: BwfMatchState) => boolean;
}) {
  const onRemoteRef = useRef(onRemoteChange);
  onRemoteRef.current = onRemoteChange;

  useEffect(() => {
    if (!match.id || match.status === "finished") return;

    // Listen to site_data changes for live_matches
    const sub = supabase.channel(`umpire_engine_${match.id}_${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "site_data", filter: "key=eq.live_matches" }, (payload) => {
        if (payload.new && (payload.new as { value?: Record<string, BwfMatchState> }).value) {
          const newMatches = (payload.new as { value?: Record<string, BwfMatchState> }).value;
          // The key in live_matches is now the match's id
          const remoteMatch = newMatches[match.id];
          const local = useUmpireStore.getState().match;
          if (remoteMatch && local && local.id === match.id && onRemoteRef.current?.(remoteMatch, local)) return;
          if (remoteMatch) {
            // Check for new takeover request
            if (remoteMatch.takeoverRequest?.status === "pending" && useUmpireStore.getState().match?.takeoverRequest?.status !== "pending") {
              setMatch({ ...useUmpireStore.getState().match!, takeoverRequest: remoteMatch.takeoverRequest });
            }
          }
        }
      }).subscribe();
      
    return () => { supabase.removeChannel(sub); };
  }, [match.id, match.status]);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      // A finished match is still unsaved work until Save Result is tapped.
      if (match.status === "playing" || (match.status === "finished" && !hasSaved)) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [match.status, hasSaved]);
}
