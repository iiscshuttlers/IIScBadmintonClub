import React, { useState, useEffect, useCallback } from "react";
import { adminService } from "@/services/adminService";
import { toast } from "sonner";
import { Save, Loader2, Bell, AlertTriangle, Power, Smartphone, Download, ToggleRight, ArrowRight } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useConfirm } from "@/contexts/ConfirmContext";
import { InfoModal } from "@/components/InfoModal";
import { AdminLoading } from "./AdminPanel";
import { themeColorFor } from "@/lib/themeColors";
import { fileDateStamp } from "@/lib/dates";

const cardCls = "bg-card rounded-2xl border border-border p-5 shadow-sm";
const inputCls = "w-full px-3 py-2.5 rounded-xl border border-border bg-background text-foreground text-sm outline-none focus:ring-2 focus:ring-primary transition";
const labelCls = "block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5";

/**
 * The club_settings keys Settings owns. Feature on/off switches
 * (showTournamentStandings, showPlayerDirectory, matchAnnouncementPush) are in
 * System → Feature flags; about/stats belong to Content → Club page.
 */
interface ClubSettings {
  maintenanceMode: boolean;
  maintenanceMessage: string;
}

// Challenge expiry, confirmation nudge and max matches a day were removed on
// 14 Dec 2026: friendly matches were dropped on 18 Nov and nothing read them.
// Stored values are left alone (saves only write keys that changed).
const DEFAULTS: ClubSettings = {
  maintenanceMode: false,
  maintenanceMessage: "Site is under maintenance. Please check back shortly.",
};
const OWNED_KEYS = Object.keys(DEFAULTS) as (keyof ClubSettings)[];

/** Open another admin panel by hash (same page). */
function openPanel(hash: string) {
  window.history.pushState(null, "", `${window.location.pathname}#${hash}`);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

export function AdminSettings() {
  const { session } = useAuth();
  const { confirm } = useConfirm();
  const [settings, setSettings] = useState<ClubSettings>(DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  // A failed load shows defaults; saving them would overwrite the real
  // settings (maintenance mode included), so Save is blocked until a retry works.
  const [loadFailed, setLoadFailed] = useState(false);
  const loadedRef = React.useRef<ClubSettings>(DEFAULTS);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const val = await adminService.getClubSettings();
      const next = { ...DEFAULTS };
      if (val) {
        for (const k of OWNED_KEYS) if (k in val) (next as Record<string, unknown>)[k] = val[k];
      }
      loadedRef.current = next;
      setSettings(next);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  const [savingUpdate, setSavingUpdate] = useState(false);
  const forceUpdatePrompt = async () => {
    if (!(await confirm({
      title: 'Force App Update',
      description: 'Are you sure you want to send a push notification to ALL users and force the update popup?',
      confirmVariant: 'danger',
      confirmLabel: 'Force Update'
    }))) return;
    setSavingUpdate(true);
    try {
      const { fetchSiteData } = await import("@/lib/siteData");
      const released = await fetch(
        `${import.meta.env.BASE_URL}data/app-version.json?v=${Date.now()}`,
        { cache: "no-store" },
      ).then((r) => r.json());

      const existing = await fetchSiteData<any>("app_version", "app-version.json").catch(() => null);
      const nextVersion = Number(released?.versionCode);

      if (!Number.isFinite(nextVersion)) {
        throw new Error("Could not read the released versionCode from app-version.json");
      }

      const newAppVersion = {
        ...(existing || {}),
        versionCode: nextVersion,
        versionName: released?.versionName ?? "Latest",
        downloadUrl:
          released?.downloadUrl ??
          "https://play.google.com/store/apps/details?id=shuttlers.iisc.com",
        changelog: "A new mandatory update is available. Please update the app to continue.",
        forcedAt: Date.now(),
      };

      await adminService.saveAppVersion(newAppVersion, session?.user?.email || "admin", nextVersion);
      
      toast.success(`Update forced to v${nextVersion} — anyone on an older build will be prompted.`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to force update");
    } finally {
      setSavingUpdate(false);
    }
  };

  const [exporting, setExporting] = useState<string | null>(null);

  const exportData = async (tableName: string, label: string) => {
    try {
      const formatSelect = document.getElementById(`fmt-${tableName}`) as HTMLSelectElement;
      const format = formatSelect ? formatSelect.value : "csv";

      setExporting(tableName);
      toast.loading(`Fetching ${label.toLowerCase()}...`, { id: "export-data" });
      const data = await adminService.exportTable(tableName);
      if (!data || data.length === 0) throw new Error(`No ${label.toLowerCase()} found`);

      const timestamp = fileDateStamp();
      const filename = `iisbc_${tableName}_backup_${timestamp}`;

      if (format === 'json') {
        const jsonString = JSON.stringify(data, null, 2);
        const blob = new Blob([jsonString], { type: "application/json" });
        triggerDownload(blob, `${filename}.json`);
      } else if (format === 'csv') {
        const headers = Object.keys(data[0]);
        const csvLines = [headers.join(",")];
        for (const row of data) {
          const line = headers.map(header => {
            let val = row[header];
            if (val === null || val === undefined) val = "";
            else if (typeof val === "object") val = JSON.stringify(val);
            else val = String(val);
            val = val.replace(/"/g, '""');
            if (val.includes(",") || val.includes('"') || val.includes("\n")) {
              val = `"${val}"`;
            }
            return val;
          });
          csvLines.push(line.join(","));
        }
        const blob = new Blob([csvLines.join("\n")], { type: "text/csv;charset=utf-8;" });
        triggerDownload(blob, `${filename}.csv`);
      } else if (format === 'xlsx') {
        // dynamic import xlsx
        const XLSX = await import("xlsx");
        const sheetData = data.map(row => {
          const newRow: any = {};
          for (const key in row) {
            newRow[key] = typeof row[key] === 'object' && row[key] !== null ? JSON.stringify(row[key]) : row[key];
          }
          return newRow;
        });
        const worksheet = XLSX.utils.json_to_sheet(sheetData);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, label);
        XLSX.writeFile(workbook, `${filename}.xlsx`);
      } else if (format === 'pdf') {
        // Native PDF print via popup
        const headers = Object.keys(data[0]);
        const paperBorder = themeColorFor("paper", "border");
        const paperHeader = themeColorFor("paper", "muted");
        let html = `<html><head><title>${label} Backup - ${timestamp}</title><style>
          body { font-family: sans-serif; margin: 20px; font-size: 10px; }
          table { width: 100%; border-collapse: collapse; }
          th, td { border: 1px solid ${paperBorder}; padding: 4px; text-align: left; }
          th { background-color: ${paperHeader}; }
          @media print { @page { size: landscape; } }
        </style></head><body>`;
        html += `<h2>${label} Backup - ${timestamp}</h2>`;
        html += `<table><thead><tr>`;
        headers.forEach(h => html += `<th>${h}</th>`);
        html += `</tr></thead><tbody>`;
        data.forEach(row => {
          html += `<tr>`;
          headers.forEach(h => {
             let val = row[h];
             if (val === null || val === undefined) val = "";
             else if (typeof val === "object") val = JSON.stringify(val);
             else val = String(val);
             html += `<td>${val.substring(0, 150)}</td>`;
          });
          html += `</tr>`;
        });
        html += `</tbody></table></body></html>`;

        const printWin = window.open('', '', 'width=800,height=600');
        if (printWin) {
          printWin.document.open();
          printWin.document.write(html);
          printWin.document.close();
          setTimeout(() => {
            printWin.print();
            printWin.close();
          }, 250);
        } else {
           throw new Error("Popup blocked! Please allow popups for PDF printing.");
        }
      }

      await adminService.logAction(`Exported ${tableName} to ${format.toUpperCase()}`, undefined, session?.user?.email || "admin");
      toast.success(`${label} exported as ${format.toUpperCase()}!`, { id: "export-data" });
    } catch (err: any) {
      toast.error(err.message || `Failed to export ${label.toLowerCase()}`, { id: "export-data" });
    } finally {
      setExporting(null);
    }
  };

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  useEffect(() => { load(); }, [load]);

  const update = <K extends keyof ClubSettings>(key: K, value: ClubSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };

  const save = async () => {
    if (loadFailed) {
      toast.error("Settings didn't load, so nothing was saved. Retry loading first.");
      return;
    }
    setSaving(true);
    try {
      // Write only the keys changed here over what is stored now, so values
      // changed in another panel (or by another admin) since this one loaded
      // aren't reverted.
      const changed: Partial<ClubSettings> = {};
      for (const k of OWNED_KEYS) {
        if (settings[k] !== loadedRef.current[k]) (changed as Record<string, unknown>)[k] = settings[k];
      }
      const fresh = (await adminService.getClubSettings()) ?? {};
      await adminService.saveClubSettings({ ...fresh, ...changed }, session?.user?.email || "admin");
      loadedRef.current = { ...loadedRef.current, ...changed };
      toast.success("Settings saved");
      setDirty(false);
    } catch (err: any) {
      toast.error(err?.message || "Save failed");
    } finally {
      setSaving(false);
    }
  };



  if (loading) return <AdminLoading label="Loading settings…" />;
  if (loadFailed) {
    return (
      <div className="rounded-2xl border border-danger/30 bg-danger/10 p-4 text-sm">
        <p className="font-black text-danger">Settings didn't load</p>
        <p className="mt-1 text-muted-foreground">Nothing is shown (or saved) until they do, so the real values can't be overwritten.</p>
        <button type="button" onClick={() => void load()} className="mt-3 min-h-[40px] rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground">
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Maintenance Mode */}
      <div className={cardCls}>
        <div className="flex items-center gap-2 mb-4">
          <Power className="w-5 h-5 text-danger" />
          <h3 className="font-black text-foreground">Maintenance Mode</h3>
          <InfoModal
            title="MAINTENANCE MODE"
            items={[
              { badge: "VISUAL", title: "Site-wide Banner", desc: "Displays a red banner across all pages notifying users of maintenance." },
              { badge: "RESTRICT", title: "Blocks Match Logging", desc: "Prevents players from logging new matches while active." }
            ]}
          />
        </div>
        <div className="flex items-center justify-between mb-4 p-4 bg-muted/50 rounded-xl border border-border">
          <div>
            <p className="font-bold text-foreground text-sm">Enable Maintenance Mode</p>
            <p className="text-xs text-muted-foreground mt-0.5">Shows a maintenance banner and optionally blocks match logging</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.maintenanceMode}
            aria-label="Maintenance mode"
            onClick={() => update("maintenanceMode", !settings.maintenanceMode)}
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span className={`relative block w-12 h-6 rounded-full transition-colors ${settings.maintenanceMode ? "bg-danger" : "bg-muted-strong"}`}>
              <span className={`absolute top-0.5 w-5 h-5 bg-background rounded-full shadow transition-all ${settings.maintenanceMode ? "left-6" : "left-0.5"}`} />
            </span>
          </button>
        </div>
        {settings.maintenanceMode && (
          <div>
            <label className={labelCls}>Maintenance Message</label>
            <textarea
              value={settings.maintenanceMessage}
              onChange={(e) => update("maintenanceMessage", e.target.value)}
              className={inputCls}
              rows={2}
              placeholder="Message to show users during maintenance..."
            />
          </div>
        )}
        {settings.maintenanceMode && (
          <div className="mt-3 flex items-center gap-2 text-xs text-warning bg-warning/10 p-3 rounded-xl border border-warning/25">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Maintenance mode is currently ON. All users will see a maintenance banner.
          </div>
        )}
      </div>


      {/* Feature on/off switches moved to System → Feature flags */}
      <div className={`${cardCls} flex flex-col gap-3 sm:flex-row sm:items-center`}>
        <ToggleRight className="hidden h-5 w-5 shrink-0 text-primary sm:block" aria-hidden />
        <div className="min-w-0 flex-1">
          <h3 className="font-black text-foreground">Feature switches</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            The standings page, the player directory and other on/off switches are in System → Feature flags.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openPanel("feature_flags")}
          className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-border px-4 text-sm font-bold text-foreground transition hover:bg-muted"
        >
          Open Feature flags <ArrowRight className="h-4 w-4" aria-hidden />
        </button>
      </div>

      {/* App Updates */}
      <div className={cardCls}>
        <div className="flex items-center gap-2 mb-4">
          <Smartphone className="w-5 h-5 text-info" />
          <h3 className="font-black text-foreground">Force App Update Prompt</h3>
          <InfoModal
            title="APP UPDATE PROMPT"
            items={[
              { badge: "FORCE", title: "Trigger Popup", desc: "This increments the internal app version code and sends a push notification. The next time users open the app, they will see a mandatory update popup." }
            ]}
          />
        </div>
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4 p-4 bg-muted/50 rounded-xl border border-border">
          <div>
            <p className="font-bold text-foreground text-sm">Send Update Notification</p>
            <p className="text-xs text-muted-foreground mt-0.5 max-w-sm">Sends a push notification to all users and forces the update popup on next launch.</p>
          </div>
          <button
            onClick={forceUpdatePrompt}
            disabled={savingUpdate}
            className="shrink-0 px-4 py-2 bg-info hover:bg-info/90 text-info-foreground text-sm font-bold rounded-xl transition disabled:opacity-50 flex items-center gap-2"
          >
            {savingUpdate ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bell className="w-4 h-4" />}
            {savingUpdate ? "Sending..." : "Send Now"}
          </button>
        </div>
      </div>

      {/* Data Export */}
      <div className={cardCls}>
        <div className="flex items-center gap-2 mb-4">
          <Download className="w-5 h-5 text-success" />
          <h3 className="font-black text-foreground">Data Export</h3>
          <InfoModal
            title="DATA EXPORT"
            items={[
              { badge: "BACKUP", title: "Instant Download", desc: "Instantly download files containing all records directly to your computer. Supports CSV, Excel, JSON, and PDF." }
            ]}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Players */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4 p-4 bg-muted/50 rounded-xl border border-border">
            <div>
              <p className="font-bold text-foreground text-sm">Players</p>
              <p className="text-[10px] text-muted-foreground mt-0.5 max-w-sm">Names, ELOs, roles, etc.</p>
            </div>
            <div className="flex items-center gap-2">
              <select id="fmt-players" className="text-xs p-1.5 rounded-lg border border-border bg-background text-foreground outline-none">
                 <option value="csv">CSV</option>
                 <option value="xlsx">Excel</option>
                 <option value="json">JSON</option>
                 <option value="pdf">PDF</option>
              </select>
              <button
                onClick={() => exportData("players", "Players")}
                disabled={exporting !== null}
                className="shrink-0 px-3 py-1.5 bg-success hover:bg-success/90 text-success-foreground text-xs font-bold rounded-lg transition disabled:opacity-50 flex items-center gap-2 shadow-sm"
              >
                {exporting === "players" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                Export
              </button>
            </div>
          </div>

          {/* Matches */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4 p-4 bg-muted/50 rounded-xl border border-border">
            <div>
              <p className="font-bold text-foreground text-sm">Matches</p>
              <p className="text-[10px] text-muted-foreground mt-0.5 max-w-sm">Scores, timestamps, umpires.</p>
            </div>
            <div className="flex items-center gap-2">
              <select id="fmt-tournament_matches" className="text-xs p-1.5 rounded-lg border border-border bg-background text-foreground outline-none">
                 <option value="csv">CSV</option>
                 <option value="xlsx">Excel</option>
                 <option value="json">JSON</option>
                 <option value="pdf">PDF</option>
              </select>
              <button
                onClick={() => exportData("tournament_matches", "Matches")}
                disabled={exporting !== null}
                className="shrink-0 px-3 py-1.5 bg-success hover:bg-success/90 text-success-foreground text-xs font-bold rounded-lg transition disabled:opacity-50 flex items-center gap-2 shadow-sm"
              >
                {exporting === "tournament_matches" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                Export
              </button>
            </div>
          </div>

          {/* Tournaments */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4 p-4 bg-muted/50 rounded-xl border border-border">
            <div>
              <p className="font-bold text-foreground text-sm">Tournaments</p>
              <p className="text-[10px] text-muted-foreground mt-0.5 max-w-sm">All tournament listings.</p>
            </div>
            <div className="flex items-center gap-2">
              <select id="fmt-tournaments" className="text-xs p-1.5 rounded-lg border border-border bg-background text-foreground outline-none">
                 <option value="csv">CSV</option>
                 <option value="xlsx">Excel</option>
                 <option value="json">JSON</option>
                 <option value="pdf">PDF</option>
              </select>
              <button
                onClick={() => exportData("tournaments", "Tournaments")}
                disabled={exporting !== null}
                className="shrink-0 px-3 py-1.5 bg-success hover:bg-success/90 text-success-foreground text-xs font-bold rounded-lg transition disabled:opacity-50 flex items-center gap-2 shadow-sm"
              >
                {exporting === "tournaments" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                Export
              </button>
            </div>
          </div>
        </div>
      </div>



      {/* Save */}
      {dirty && (
        <div className="sticky bottom-6 flex justify-end">
          <button
            onClick={save}
            disabled={saving}
            className="flex items-center gap-2 px-6 py-3 rounded-xl bg-primary hover:bg-primary text-primary-foreground font-bold shadow-lg shadow-primary/20 transition disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {saving ? "Saving…" : "Save Settings"}
          </button>
        </div>
      )}
    </div>
  );
}
