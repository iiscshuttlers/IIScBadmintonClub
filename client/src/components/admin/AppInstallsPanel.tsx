import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Smartphone } from "lucide-react";
import { AdminPanel, AdminEmptyState, AdminLoading } from "./AdminPanel";
import { fetchAppInstallSummary } from "@/services/appInstalls";
import { DEFAULT_BELOW_BUILD, parseBuild, versionLabel } from "@/lib/appInstalls";
import { formatRelative } from "@/lib/dates";
import { formatNumber } from "@/lib/utils";

const DAYS = 30;

/**
 * Admin → System → App installs: which versions installs run (last 30 days),
 * push tokens alongside, and the members still on a build below X.
 */
export function AppInstallsPanel() {
  const [belowInput, setBelowInput] = useState(String(DEFAULT_BELOW_BUILD));
  const below = parseBuild(belowInput) ?? DEFAULT_BELOW_BUILD;

  const q = useQuery({
    queryKey: ["admin", "app-installs", below, DAYS],
    queryFn: () => fetchAppInstallSummary(below, DAYS),
    // Member names: not kept in the session cache.
    meta: { persist: false },
    // Typing a new build number keeps the panel (and the focused box) on
    // screen while the new count loads, instead of swapping in a spinner.
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    retry: 1,
  });
  const s = q.data?.summary ?? null;

  return (
    <AdminPanel
      title="App installs"
      description={`Which versions members run, from installs seen in the last ${DAYS} days.`}
      icon={Smartphone}
    >
      {q.isLoading ? (
        <AdminLoading label="Counting installs…" />
      ) : q.isError ? (
        <AdminEmptyState title="Couldn't load installs" description={q.error instanceof Error ? q.error.message : undefined} />
      ) : !q.data?.available || !s ? (
        <AdminEmptyState
          icon={Smartphone}
          title="Install records aren't switched on yet"
          description="They start once migration 20261222180000_app_installs is applied and a release with install reporting is out."
        />
      ) : (
        <div className="space-y-5">
          <section className="rounded-3xl border border-border bg-card p-4 sm:p-5 space-y-2" aria-labelledby="below-build-title">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h3 id="below-build-title" className="text-sm font-black text-foreground">Members on an old build</h3>
              <label className="flex items-center gap-2 text-xs font-bold text-soft">
                Below build
                <input
                  inputMode="numeric"
                  value={belowInput}
                  onChange={(e) => setBelowInput(e.target.value.replace(/\D/g, "").slice(0, 7))}
                  className="w-24 min-h-[44px] rounded-xl border border-border bg-background px-3 text-sm font-normal text-foreground"
                />
              </label>
            </div>
            <p className="text-3xl font-black tabular-nums text-foreground">
              {formatNumber(s.belowMembers.length)}
              <span className="ml-2 text-sm font-bold text-muted-foreground">
                signed-in member{s.belowMembers.length === 1 ? "" : "s"} still use a build below {s.belowBuild}
              </span>
            </p>
            {s.belowSignedOut > 0 && (
              <p className="text-xs text-muted-foreground">Plus {formatNumber(s.belowSignedOut)} install{s.belowSignedOut === 1 ? "" : "s"} not linked to a player below it.</p>
            )}
            <p className="text-xs text-soft">When this reaches 0, the parked contact-columns restriction can ship.</p>
            <p className="text-xs text-muted-foreground">
              Builds 4.40 and older can't report, so compare the installs below with the push tokens.
            </p>
            {s.belowMembers.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer min-h-[44px] flex items-center font-bold text-primary">Who</summary>
                <ul className="mt-1 space-y-1">
                  {s.belowMembers.map((m) => (
                    <li key={m.playerId} className="flex flex-wrap justify-between gap-2 text-xs">
                      <span className="font-bold text-foreground">{m.name ?? "A member"}</span>
                      <span className="text-muted-foreground">
                        {m.platform === "android" ? "Android" : "Website"} {versionLabel(m.versionName, m.build)}
                        {m.lastSeen ? ` · seen ${formatRelative(m.lastSeen)}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Stat label="Installs" value={s.totals.installs} hint={`${formatNumber(s.totals.members)} members`} />
            <Stat label="Android" value={s.totals.android} hint="signed in" />
            <Stat label="Website" value={s.totals.web} hint="signed in" />
            <Stat
              label="Push tokens"
              value={s.pushTokens.total}
              hint={`${formatNumber(s.pushTokens.refreshed)} refreshed in ${s.days} days · ${formatNumber(s.pushTokens.members)} members`}
            />
          </div>

          {s.versions.length === 0 ? (
            <AdminEmptyState icon={Smartphone} title="No installs yet" description="Installs appear here once they open a release with install reporting." />
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-border bg-card">
              <table className="w-full text-sm">
                <caption className="sr-only">Installs per version, last {s.days} days</caption>
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th scope="col" className="px-3 py-2 font-bold">Version</th>
                    <th scope="col" className="px-3 py-2 font-bold">Platform</th>
                    <th scope="col" className="px-3 py-2 text-right font-bold">Installs</th>
                    <th scope="col" className="px-3 py-2 text-right font-bold">Members</th>
                    <th scope="col" className="px-3 py-2 font-bold">Last seen</th>
                  </tr>
                </thead>
                <tbody>
                  {s.versions.map((v) => (
                    <tr key={`${v.platform}-${v.versionName}-${v.build}`} className="border-b border-border last:border-0">
                      <td className="px-3 py-2 font-bold text-foreground tabular-nums">
                        {versionLabel(v.versionName, v.build)}
                        {v.build !== null && v.build < s.belowBuild && <span className="ml-2 text-xs font-bold text-warning">old</span>}
                      </td>
                      <td className="px-3 py-2 text-soft">{v.platform === "android" ? "Android" : "Website"}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-foreground">
                        {formatNumber(v.installs)}
                        {v.signedOut > 0 && <span className="text-xs text-muted-foreground"> ({formatNumber(v.signedOut)} out)</span>}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-foreground">{formatNumber(v.members)}</td>
                      <td className="px-3 py-2 text-xs text-muted-foreground">{v.lastSeen ? formatRelative(v.lastSeen) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </AdminPanel>
  );
}

function Stat({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-3">
      <p className="text-xs font-bold text-muted-foreground">{label}</p>
      <p className="text-2xl font-black tabular-nums text-foreground">{formatNumber(value)}</p>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}
