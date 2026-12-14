import { useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Share } from "@capacitor/share";
import { toast } from "sonner";
import { Share2 } from "lucide-react";
import { getBaseShareUrl } from "@/lib/utils";
import { tournamentRecapPath } from "@/lib/tournamentRecap";
import { track } from "@/lib/analytics";

/**
 * Share a player's tournament recap: the native sheet in the app, Web Share
 * in the browser, else copy the link. A plain https link with ?player= so
 * whoever opens it sees this player's recap (Android opens it in the app
 * when installed).
 */
export function ShareRecapButton({
  tournamentId,
  playerId,
  title,
  text,
  className,
}: {
  tournamentId: string;
  playerId: string;
  title: string;
  text: string;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const share = async () => {
    const url = `${getBaseShareUrl()}${tournamentRecapPath(tournamentId, playerId)}`;
    track("tournament_recap_shared");
    setBusy(true);
    try {
      if (Capacitor.isNativePlatform()) {
        await Share.share({ title, text, url, dialogTitle: "Share the recap" });
      } else if (navigator.share) {
        await navigator.share({ title, text, url });
      } else {
        await navigator.clipboard.writeText(url);
        toast.success("Link copied");
      }
    } catch (err: unknown) {
      // Closing the share sheet is not an error.
      const msg = err instanceof Error ? err.message : String(err ?? "");
      if (!/cancel|abort/i.test(msg)) toast.error("Couldn't share the link");
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      onClick={() => void share()}
      disabled={busy}
      className={
        className ??
        "inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-hero-accent px-4 text-sm font-black text-hero-accent-foreground disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hero-foreground"
      }
    >
      <Share2 className="h-4 w-4" aria-hidden /> Share
    </button>
  );
}
