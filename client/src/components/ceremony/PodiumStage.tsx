import { Medal } from "lucide-react";
import type { CategoryPodium, MedalTier } from "@/lib/ceremony";
import { cn } from "@/lib/utils";

const TIER: Record<MedalTier, { title: string; text: string; ring: string; fill: string; lift: string; order: string }> = {
  gold: { title: "Gold", text: "text-gold", ring: "border-gold", fill: "bg-gold/15", lift: "sm:min-h-[19rem]", order: "order-1 sm:order-2" },
  silver: { title: "Silver", text: "text-silver", ring: "border-silver", fill: "bg-silver/15", lift: "sm:min-h-[16rem]", order: "order-2 sm:order-1" },
  bronze: { title: "Bronze", text: "text-bronze", ring: "border-bronze", fill: "bg-bronze/15", lift: "sm:min-h-[13rem]", order: "order-3 sm:order-3" },
};

/**
 * One category on the venue screen: silver, gold, bronze side by side (gold
 * in the middle, tallest); stacked gold-first on a phone. A tier that isn't
 * revealed yet shows only its medal name.
 */
export function PodiumStage({ podium, shown }: { podium: CategoryPodium; shown: readonly MedalTier[] }) {
  const names: Record<MedalTier, string[]> = {
    gold: podium.gold ? [podium.gold] : [],
    silver: podium.silver ? [podium.silver] : [],
    bronze: podium.bronze,
  };
  const tiers = (["gold", "silver", "bronze"] as MedalTier[]).filter((t) => names[t].length > 0);

  return (
    <div className="flex w-full max-w-5xl flex-col items-center gap-6 sm:gap-10">
      <h2 className="text-center text-3xl font-black tracking-tight text-foreground sm:text-6xl">{podium.label}</h2>
      <div className="grid w-full grid-cols-1 items-end gap-3 sm:grid-cols-3 sm:gap-5">
        {tiers.map((t) => {
          const s = TIER[t];
          const open = shown.includes(t);
          return (
            <div
              key={t}
              className={cn(
                "flex flex-col items-center justify-end gap-2 rounded-3xl border-2 p-4 text-center transition-all duration-700 motion-reduce:transition-none sm:p-6",
                s.order,
                s.lift,
                open ? cn(s.ring, s.fill) : "border-border bg-card/60",
              )}
              aria-live="polite"
            >
              <Medal className={cn("h-10 w-10 sm:h-14 sm:w-14", open ? s.text : "text-faint")} aria-hidden />
              <p className={cn("text-xs font-black uppercase tracking-[0.25em] sm:text-sm", open ? s.text : "text-muted-foreground")}>{s.title}</p>
              <div
                className={cn(
                  "min-h-[3rem] space-y-1 transition-all duration-700 motion-reduce:transition-none",
                  open ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0",
                )}
              >
                {open &&
                  names[t].map((n) => (
                    <p key={n} className="break-words text-xl font-black leading-tight text-foreground sm:text-3xl">
                      {n}
                    </p>
                  ))}
              </div>
              {!open && <p className="text-3xl font-black text-faint" aria-label={`${s.title} not revealed yet`}>?</p>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
