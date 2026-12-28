import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { downloadMyData } from "@/services/myDataService";

/**
 * Settings → Your Data → "Download my data": one JSON file with what the app
 * keeps about the member (lib/myDataExport.ts), read with their own session.
 */
export function DownloadMyData() {
  const { session, profile } = useAuth();
  const [busy, setBusy] = useState(false);
  const authUserId = session?.user?.id ?? null;
  // A login without a player record still has notifications and follows.
  const playerId = profile?.id ?? authUserId;

  const run = async () => {
    if (!authUserId || !playerId || busy) return;
    setBusy(true);
    try {
      const { fileName, data } = await downloadMyData({ authUserId, playerId });
      if (data.couldNotRead.length > 0) {
        toast.warning(`Saved ${fileName}, but ${data.couldNotRead.length} part(s) couldn't be read. The file lists them.`);
      } else {
        toast.success(`Saved ${fileName}`);
      }
    } catch (e) {
      toast.error(`Couldn't save your data: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-4 space-y-3">
      <p className="text-xs text-muted-foreground">
        One file (JSON) with your profile, tournament entries, matches, notifications, follows and alert settings,
        private notes and everything else that's yours. Only your own records: other players appear by name only.
      </p>
      <Button type="button" onClick={() => void run()} disabled={!authUserId || busy} className="w-full sm:w-auto">
        {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Download className="w-4 h-4" aria-hidden />}
        {busy ? "Preparing your file…" : "Download my data"}
      </Button>
    </div>
  );
}
