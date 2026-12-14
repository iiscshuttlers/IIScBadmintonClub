import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ExternalLink, Loader2, PlaySquare, Video } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/lib/supabase";
import { fetchSiteData } from "@/lib/siteData";
import { useManagedTournaments } from "@/hooks/useManagedTournaments";
import { setMatchVideo } from "@/services/tournament/matchRequests";
import type { MatchView } from "@/lib/matchView";
import {
  suggestVideosForMatch,
  youTubeId,
  youTubeStart,
  youTubeThumbnail,
  youTubeWatchUrl,
  type ClubVideo,
} from "@/lib/matchVideo";

/**
 * The match's video link, read on its own: if the column or the request
 * fails, only the "Watch" card disappears, never the match page.
 */
function useMatchVideoUrl(tournamentId: string, matchId: string) {
  return useQuery({
    // "tournament_matches" prefix: refreshed by RealtimeProvider on change.
    queryKey: ["tournament_matches", tournamentId, "video", matchId],
    queryFn: async (): Promise<string | null> => {
      const { data, error } = await supabase.from("tournament_matches").select("video_url").eq("id", matchId).maybeSingle();
      if (error) return null;
      return ((data as { video_url?: string | null } | null)?.video_url ?? null) || null;
    },
    staleTime: 60_000,
    retry: 0,
  });
}

/**
 * "Watch" on the match page: the linked YouTube video for everyone, and for
 * the tournament's managers a way to link one, with suggestions from the
 * club channel's uploads.
 */
export function MatchVideoCard({ view, tournamentId, tournamentName }: { view: MatchView; tournamentId: string; tournamentName: string }) {
  const video = useMatchVideoUrl(tournamentId, view.id);
  const { canManage } = useManagedTournaments();
  const manager = canManage(tournamentId);
  const [linking, setLinking] = useState(false);
  const played = view.state === "completed" || view.state === "live" || view.state === "walkover";

  const id = youTubeId(video.data);
  if (!id && !(manager && played)) return null;

  return (
    <section aria-label="Match video" className="bg-card rounded-3xl border border-border shadow-sm p-5 sm:p-6 space-y-3">
      <h2 className="flex items-center gap-2 text-sm font-black text-foreground">
        <PlaySquare className="w-4 h-4 text-primary" aria-hidden /> Watch
      </h2>
      {id ? (
        <a
          href={youTubeWatchUrl(id, youTubeStart(video.data))}
          target="_blank"
          rel="noopener noreferrer"
          className="group block overflow-hidden rounded-2xl border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span className="relative block aspect-video bg-muted">
            <img src={youTubeThumbnail(id)} alt="" loading="lazy" className="h-full w-full object-cover" />
            <span className="absolute inset-0 flex items-center justify-center bg-media/30 group-hover:bg-media/40 transition-colors">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-media/80 px-4 py-2 text-sm font-black text-on-media">
                <PlaySquare className="w-4 h-4" aria-hidden /> Watch on YouTube
              </span>
            </span>
          </span>
          <span className="sr-only">Opens YouTube in a new tab</span>
        </a>
      ) : (
        <p className="text-sm text-muted-foreground">No video linked yet.</p>
      )}
      {manager && played && (
        <>
          <button
            type="button"
            onClick={() => setLinking(true)}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl border border-border text-sm font-black text-foreground"
          >
            <Video className="w-4 h-4" aria-hidden /> {id ? "Change video" : "Link a video"}
          </button>
          {linking && (
            <LinkVideoDialog
              view={view}
              tournamentId={tournamentId}
              tournamentName={tournamentName}
              current={video.data ?? null}
              onClose={() => setLinking(false)}
            />
          )}
        </>
      )}
    </section>
  );
}

function LinkVideoDialog({
  view,
  tournamentId,
  tournamentName,
  current,
  onClose,
}: {
  view: MatchView;
  tournamentId: string;
  tournamentName: string;
  current: string | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [url, setUrl] = useState(current ?? "");
  const [busy, setBusy] = useState(false);
  const clubVideos = useQuery({
    queryKey: ["site_data", "videos", "visible"],
    queryFn: async (): Promise<ClubVideo[]> => {
      const all = await fetchSiteData<ClubVideo[]>("videos", "videos.json");
      // Hidden videos stay in the list only so the sync won't re-add them.
      return (Array.isArray(all) ? all : []).filter((v) => !v.hidden);
    },
    staleTime: 5 * 60_000,
  });
  const suggestions = useMemo(
    () => suggestVideosForMatch(view, tournamentName, clubVideos.data ?? []),
    [view, tournamentName, clubVideos.data],
  );
  const typedId = youTubeId(url);

  const save = async (next: string | null) => {
    setBusy(true);
    try {
      await setMatchVideo(view.id, next);
      toast.success(next ? "Video linked. Everyone can watch it from the match page." : "Video link removed.");
      void qc.invalidateQueries({ queryKey: ["tournament_matches", tournamentId] });
      onClose();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      toast.error(/set_match_video|function/i.test(msg) ? "Video links aren't switched on yet." : msg || "Couldn't save the link.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Link a video</DialogTitle>
          <DialogDescription>
            {view.sides[0].label} vs {view.sides[1].label}. Pick one of the club channel's uploads or paste a YouTube link.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <p className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1">Suggested from the club channel</p>
            {clubVideos.isPending ? (
              <p className="text-sm text-muted-foreground" role="status">Loading the channel's videos…</p>
            ) : suggestions.length === 0 ? (
              <p className="text-sm text-muted-foreground">No upload looks like this match. Paste a link below.</p>
            ) : (
              <ul className="space-y-2">
                {suggestions.map((s) => (
                  <li key={s.video.videoId}>
                    <button
                      type="button"
                      onClick={() => setUrl(youTubeWatchUrl(s.video.videoId))}
                      aria-pressed={typedId === s.video.videoId}
                      className={`flex w-full items-center gap-3 rounded-xl border p-2 text-left min-h-[44px] ${
                        typedId === s.video.videoId ? "border-primary bg-primary/10" : "border-border hover:border-primary/40"
                      }`}
                    >
                      <img src={youTubeThumbnail(s.video.videoId)} alt="" loading="lazy" className="h-12 w-20 shrink-0 rounded-lg object-cover bg-muted" />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-bold text-foreground">{s.video.youtubeTitle ?? s.video.title}</span>
                        <span className="block truncate text-xs text-muted-foreground">Matches: {s.why.join(", ")}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <label className="block text-sm font-bold text-foreground">
            YouTube link
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://youtu.be/…"
              inputMode="url"
              className="mt-1 w-full min-h-[44px] rounded-xl border border-border bg-background px-3 text-sm text-foreground"
            />
          </label>
          {url.trim() && !typedId && <p className="text-xs font-bold text-warning">That isn't a YouTube video link.</p>}
          {typedId && (
            <a
              href={youTubeWatchUrl(typedId, youTubeStart(url))}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-bold text-primary underline underline-offset-2"
            >
              Check it on YouTube <ExternalLink className="w-3 h-3" aria-hidden />
            </a>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            {current && (
              <button
                type="button"
                disabled={busy}
                onClick={() => save(null)}
                className="min-h-[44px] px-4 text-sm font-bold text-danger disabled:opacity-60"
              >
                Remove link
              </button>
            )}
            <button type="button" onClick={onClose} className="min-h-[44px] px-4 text-sm font-bold text-muted-foreground">
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || !typedId}
              onClick={() => typedId && save(youTubeWatchUrl(typedId, youTubeStart(url)))}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-primary text-primary-foreground text-sm font-black disabled:opacity-60"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Save link
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
