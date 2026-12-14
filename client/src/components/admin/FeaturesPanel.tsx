import { useState } from "react";
import { Grid, BarChart3 } from "lucide-react";
import { AdminAllFeaturesPanel } from "./AdminAllFeaturesPanel";
import { FeatureMapDashboard } from "./FeatureMapDashboard";

/**
 * The read-only feature catalog ("All Features" + "Codebase Survey") with
 * sub-tabs. Shown under System › Feature flags, below the on/off switches
 * (FeatureFlagsPanel). Live operational tools are in Live Ops.
 */
type SubTab = "catalog" | "survey";

const SUB_TABS: { id: SubTab; label: string; icon: typeof Grid }[] = [
  { id: "catalog", label: "Catalog", icon: Grid },
  { id: "survey", label: "Survey", icon: BarChart3 },
];

export function FeaturesPanel() {
  const [tab, setTab] = useState<SubTab>("catalog");

  return (
    <div className="space-y-6">
      <div role="group" aria-label="Catalog view" className="flex w-fit gap-1 rounded-2xl border border-border bg-card p-1.5 shadow-sm">
        {SUB_TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={active}
              onClick={() => setTab(t.id)}
              className={`flex min-h-[44px] items-center gap-2 rounded-xl px-5 py-2 text-sm font-bold transition-all ${
                active
                  ? "bg-primary/40 text-primary"
                  : "text-muted-foreground hover:bg-muted"
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden />
              {t.label}
            </button>
          );
        })}
      </div>

      <div className={tab === "catalog" ? "block" : "hidden"}>
        <AdminAllFeaturesPanel />
      </div>
      <div className={tab === "survey" ? "block" : "hidden"}>
        <FeatureMapDashboard />
      </div>
    </div>
  );
}
