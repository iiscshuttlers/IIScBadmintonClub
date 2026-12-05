/**
 * Display text for bracket slot placeholders. Pure; no React.
 */
const SHORT_STAGE: Record<string, string> = { RD1: "R1", REP: "Rep", PI: "Play-in", QF: "QF", SF: "SF", F: "Final" };

/**
 * Readable form of a slot placeholder that points at another match:
 * "Loser of XD_RD1_09" → "Loser of R1 #9", "Winner of MS_KO32_01" →
 * "Winner of R32 #1", "Winner of MS_QF_02" → "Winner of QF #2". Covers both
 * draw formats (a knockout's early rounds are `MS_R2_03` → "R2 #3"). Anything
 * else comes back unchanged. Display only: path tracing keys on the raw label.
 */
export function friendlySlotLabel(label: string | null | undefined): string {
  return (label ?? "").replace(
    /^(Winner|Loser) of \S+?_(RD1|REP|PI|KO\d+|R\d+|QF|SF|F)_(\d+)$/,
    (_m, who: string, stage: string, num: string) => {
      const short = SHORT_STAGE[stage] ?? stage.replace(/^KO/, "R");
      return `${who} of ${short} #${Number(num)}`;
    },
  );
}

/**
 * Whether a match can be played yet: both sides hold an entry. Otherwise the
 * earlier matches it waits on, readable ("R1 #3", "Rep #2"); an empty or TBD
 * side waits on something unnamed.
 */
export function matchReadiness(m: { team1_label?: string | null; team2_label?: string | null }): { ready: boolean; waitsFor: string[] } {
  const waitsFor: string[] = [];
  for (const raw of [m.team1_label, m.team2_label]) {
    const label = (raw ?? "").trim();
    const ref = /^(?:Winner|Loser) of (.+)$/i.exec(label);
    if (ref) waitsFor.push(friendlySlotLabel(label).replace(/^(?:Winner|Loser) of /i, ""));
    else if (!label || /^tbd$/i.test(label)) waitsFor.push("an earlier result");
  }
  return { ready: waitsFor.length === 0, waitsFor: [...new Set(waitsFor)] };
}

/**
 * A slot that doesn't hold an entry yet: "Winner of …", "Loser of …", TBD,
 * BYE or empty. Nobody to follow in a bracket, and the match can't be
 * played. Mirrored in verify_tournament_readiness (migration 20261205140000).
 */
export function isPlaceholderLabel(label: string | null | undefined): boolean {
  const l = (label ?? "").trim();
  return l === "" || /^(tbd|bye)$/i.test(l) || /^(winner|loser) of /i.test(l);
}

/** "BYE" or the organisers' filler entry ("Buffer", "Buffer Player"): a side nobody plays. */
export function isByeLabel(label: string | null | undefined): boolean {
  return /^(bye|buffer(\s+player)?)$/i.test((label ?? "").trim());
}

type ByeMatch = {
  status?: string | null;
  team1_label?: string | null;
  team2_label?: string | null;
  player1_id?: string | null;
  player2_id?: string | null;
  player3_id?: string | null;
  player4_id?: string | null;
};

/**
 * The side that wins by walkover when a real entry meets a bye, else null:
 * nothing to do yet (the other side is still "Winner of …"), both sides are
 * byes, or the match has started or finished. A bye side holds no player.
 */
export function byeWalkoverSide(m: ByeMatch): 1 | 2 | null {
  if (m.status && !["scheduled", "pending"].includes(m.status)) return null;
  const bye1 = isByeLabel(m.team1_label) && !m.player1_id && !m.player3_id;
  const bye2 = isByeLabel(m.team2_label) && !m.player2_id && !m.player4_id;
  if (bye1 === bye2) return null;
  const other = bye1 ? m.team2_label : m.team1_label;
  if (isPlaceholderLabel(other) || isByeLabel(other)) return null;
  return bye1 ? 2 : 1;
}
