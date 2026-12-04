/**
 * Readable bracket slot placeholders for notification text. Pure: no Deno
 * or Supabase imports, so vitest can check it matches client/src/lib/slotLabel.ts
 * (test/lib/slotLabelSync.test.ts).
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
