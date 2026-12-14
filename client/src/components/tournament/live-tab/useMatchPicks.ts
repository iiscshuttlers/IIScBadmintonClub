import { useState, useEffect } from "react";
import type { AuthContextType } from "@/contexts/AuthContext";
import { getLiveMatchPicks, saveLiveMatchPick, fetchPollRevealedMatches, updatePollRevealedMatches } from "@/services/feedService";

/** The viewer's match-prediction picks and the polls an admin has revealed. */
export function useMatchPicks(ownProfile: AuthContextType["profile"], isAdmin: boolean) {
  const [picks, setPicks] = useState<Record<string, 1 | 2>>({});
  const [revealedMatchIds, setRevealedMatchIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!ownProfile?.id) return;
    const loadPicks = async () => {
      try {
        const myVotes = await getLiveMatchPicks(ownProfile.id);
        setPicks(myVotes);
        const revealed = await fetchPollRevealedMatches();
        setRevealedMatchIds(revealed);
      } catch (err) {
        console.error("Failed to load picks/revealed matches:", err);
      }
    };
    loadPicks();
  }, [ownProfile?.id]);

  const handlePick = async (matchId: string, team: 1 | 2) => {
    if (!ownProfile?.id) return;
    setPicks(prev => ({ ...prev, [matchId]: team }));
    await saveLiveMatchPick(matchId, ownProfile.id, team);
  };

  const handleToggleReveal = async (matchId: string) => {
    if (!isAdmin) return;
    const isRevealed = !!revealedMatchIds[matchId];
    const nextState = { ...revealedMatchIds, [matchId]: !isRevealed };
    setRevealedMatchIds(nextState);
    await updatePollRevealedMatches(nextState);
  };

  return { picks, revealedMatchIds, handlePick, handleToggleReveal };
}
