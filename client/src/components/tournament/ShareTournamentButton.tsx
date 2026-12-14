import { Capacitor } from "@capacitor/core";
import { Share } from "@capacitor/share";
import { Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getBaseShareUrl } from "@/lib/utils";
import { tournamentPath } from "@/lib/tournamentRoutes";
import { track } from "@/lib/analytics";

/**
 * Share a tournament's page. A plain https link, so Android opens it in the
 * app when installed (verified App Link) and in the browser otherwise.
 */
export function ShareTournamentButton({ tournamentId, tournamentName }: { tournamentId: string; tournamentName: string }) {
  const handleShare = async () => {
    const url = `${getBaseShareUrl()}${tournamentPath(tournamentId)}`;
    const text = `🏸 ${tournamentName}: draws, schedule and live scores on IISc Badminton Club.`;
    track("tournament_shared");
    try {
      if (Capacitor.isNativePlatform()) {
        await Share.share({ title: tournamentName, text, url, dialogTitle: "Share tournament" });
      } else if (navigator.share) {
        await navigator.share({ title: tournamentName, text, url });
      } else {
        await navigator.clipboard.writeText(url);
        toast.success("Link copied");
      }
    } catch (err: unknown) {
      // Closing the share sheet is not an error.
      const msg = err instanceof Error ? err.message : String(err ?? "");
      if (!/cancel|abort/i.test(msg)) toast.error("Couldn't share the link");
    }
  };

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={handleShare}
      aria-label={`Share ${tournamentName}`}
      title="Share this tournament"
      className="font-bold shadow-sm hover:border-primary text-soft"
    >
      <Share2 className="w-3.5 h-3.5 sm:mr-1.5 text-primary" aria-hidden />
      <span className="hidden sm:inline">Share</span>
    </Button>
  );
}
