import { Bell, BellOff, BellRing, Megaphone, MegaphoneOff } from "lucide-react";
import { useGalleryAlerts } from "@/hooks/useGalleryAlerts";
import { formatText } from "./galleryItems";

interface AlbumFilterPillsProps {
  activeTab: "albums" | "photos" | "videos";
  subfolders: string[];
  selectedSubfolder: string;
  setSelectedSubfolder: (sub: string) => void;
  selectedCategory: string;
  updateUrlFilter: (filterValue: string, isSubfolder: boolean) => void;
  alertAlbums: Set<string>;
  isAdmin: boolean;
  alerts: ReturnType<typeof useGalleryAlerts>;
  handleAlbumMute: (e: React.MouseEvent, album: string) => void;
  handleAlbumAlert: (e: React.MouseEvent, album: string) => void;
}

/** Album (sub-folder) pills with the per-album alert bell and admin megaphone. */
export function AlbumFilterPills({
  activeTab,
  subfolders,
  selectedSubfolder,
  setSelectedSubfolder,
  selectedCategory,
  updateUrlFilter,
  alertAlbums,
  isAdmin,
  alerts,
  handleAlbumMute,
  handleAlbumAlert,
}: AlbumFilterPillsProps) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:gap-3 justify-center mb-12 animate-in fade-in slide-in-from-top-4 w-full sm:max-w-2xl sm:mx-auto">
      <button
        onClick={() => {
          setSelectedSubfolder("all");
          updateUrlFilter(selectedCategory, false);
        }}
        className={`col-span-2 w-full px-5 py-2.5 sm:py-2 rounded-xl sm:rounded-full text-sm font-semibold transition ${
          selectedSubfolder === "all"
            ? "bg-info text-on-accent"
            : "bg-muted text-muted-foreground hover:bg-muted-strong"
        }`}
      >
        {activeTab === "photos" ? "Photos" : "Albums"}
      </button>
      {subfolders.map((sub, i) => {
        const isOddLast = (subfolders.length % 2 !== 0) && (i === subfolders.length - 1);
        const label = formatText(sub);
        const canAlert = alertAlbums.has(sub);
        const showMute = canAlert && isAdmin;
        const alertOn = alerts.signedIn && alerts.isOn(sub);
        const mutedForEveryone = alerts.isMutedForEveryone(sub);
        // On the selected (accent) pill, icons take the pill's text colour for contrast.
        const selected = selectedSubfolder === sub;
        const bellTitle = !alerts.signedIn
          ? `Sign in to get alerts for new photos in ${label}`
          : !alerts.enabled
            ? "Gallery photo alerts are off in Notification settings"
            : alertOn
              ? `Alerts on: you'll be notified about new photos in ${label}. Click to turn off.`
              : alerts.isMutedForMe(sub)
                ? `Muted for everyone by admins. Click to get alerts for ${label} anyway.`
                : `Alerts off for ${label}. Click to turn on.`;
        return (
          <div key={sub} className={`flex items-center gap-1 group relative w-full ${isOddLast ? 'col-span-2' : 'col-span-1'}`}>
            <button
              onClick={() => {
                setSelectedSubfolder(sub);
                updateUrlFilter(sub, true);
              }}
              className={`w-full px-4 py-2.5 sm:py-2 rounded-xl sm:rounded-full text-[13px] sm:text-sm font-semibold transition truncate ${
                showMute ? "pr-[4.5rem]" : canAlert ? "pr-10" : ""
              } ${
                selectedSubfolder === sub
                  ? "bg-info text-on-accent shadow-md"
                  : "bg-muted text-muted-foreground hover:bg-muted-strong"
              }`}
            >
              {label}
            </button>
            {showMute && (
              <button
                onClick={(e) => handleAlbumMute(e, sub)}
                className={`absolute right-9 p-1.5 rounded-full transition-colors ${
                  selected
                    ? mutedForEveryone
                      ? "text-on-accent/70 hover:text-on-accent hover:bg-on-accent/15"
                      : "text-on-accent bg-on-accent/15 hover:bg-on-accent/25"
                    : mutedForEveryone
                      ? "text-muted-foreground hover:text-danger hover:bg-danger/10"
                      : "text-danger hover:text-danger/80 bg-danger/10"
                }`}
                title={mutedForEveryone
                  ? `Muted for everyone: new photos in ${label} don't alert members. Click to alert everyone.`
                  : `New photos in ${label} alert everyone. Click to mute this album for everyone.`}
                aria-label={mutedForEveryone ? `Alert everyone about ${label}` : `Mute ${label} for everyone`}
                aria-pressed={!mutedForEveryone}
              >
                {mutedForEveryone ? <MegaphoneOff className="w-3.5 h-3.5" /> : <Megaphone className="w-3.5 h-3.5" />}
              </button>
            )}
            {canAlert && (
              <button
                onClick={(e) => handleAlbumAlert(e, sub)}
                className={`absolute right-1.5 p-1.5 rounded-full transition-colors ${
                  selected
                    ? alertOn
                      ? "text-on-accent bg-on-accent/15 hover:bg-on-accent/25"
                      : "text-on-accent/70 hover:text-on-accent hover:bg-on-accent/15"
                    : alertOn
                      ? "text-primary hover:text-primary bg-primary/10"
                      : "text-muted-foreground hover:text-primary hover:bg-primary/10"
                }`}
                title={bellTitle}
                aria-label={alertOn ? `Turn off alerts for ${label}` : `Turn on alerts for ${label}`}
                aria-pressed={alertOn}
              >
                {alertOn
                  ? <BellRing className="w-3.5 h-3.5" />
                  : alerts.signedIn
                    ? <BellOff className="w-3.5 h-3.5" />
                    : <Bell className="w-3.5 h-3.5" />}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
