import { useState, useEffect } from "react";
import { seedForSide, type PublishedSeeds } from "@/lib/seeding";
import type { BracketMatch } from "./types";

export const sideSeeds = (m: BracketMatch, seeds: PublishedSeeds | null | undefined): [number | null, number | null] => [
  seedForSide(seeds, [m.player1_id, m.player3_id], m.team1_label),
  seedForSide(seeds, [m.player2_id, m.player4_id], m.team2_label),
];

/** Published seed after a name: stays visible when the name truncates. */
export function SeedTag({ seed }: { seed: number | null }) {
  if (seed == null) return null;
  return (
    <span className="shrink-0 text-[10px] font-black text-primary tabular-nums" title={`Seed ${seed}`}>
      [{seed}]<span className="sr-only"> seed {seed}</span>
    </span>
  );
}

export const CAT_BOX_COLORS_DARK: Record<string, string> = {
  MS: "bg-cat-ms/10 border-cat-ms/25 hover:border-cat-ms/50 hover:shadow-cat-ms/20",
  WS: "bg-cat-ws/10 border-cat-ws/25 hover:border-cat-ws/50 hover:shadow-cat-ws/20",
  MD: "bg-cat-md/10 border-cat-md/20 hover:border-cat-md/50 hover:shadow-cat-md/20",
  WD: "bg-cat-wd/10 border-cat-wd/25 hover:border-cat-wd/50 hover:shadow-cat-wd/20",
  XD: "bg-cat-xd/10 border-cat-xd/25 hover:border-cat-xd/50 hover:shadow-cat-xd/20",
  BS: "bg-team/10 border-team/25 hover:border-team/50 hover:shadow-team/20",
  GS: "bg-danger/10 border-danger/25 hover:border-danger/50 hover:shadow-danger/20",
  BD: "bg-accent/10 border-accent/25 hover:border-accent/50 hover:shadow-accent/20",
  GD: "bg-individual/10 border-individual/25 hover:border-individual/50 hover:shadow-individual/20",
};

export function useIsMobile() {
  const [isMobile, setIsMobile] = useState(() => window.innerWidth < 640);
  useEffect(() => {
    const handler = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener("resize", handler);
    return () => window.removeEventListener("resize", handler);
  }, []);
  return isMobile;
}
