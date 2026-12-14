import type { Session } from "@supabase/supabase-js";
import { Play, PlayCircle } from "lucide-react";
import { Youtube } from "@/components/ui/brandIcons";
import { TeaserOverlay } from "@/components/TeaserOverlay";

interface VideosTabSectionProps {
  session: Session | null;
  videos: any[];
  setActiveVideo: (video: any | null) => void;
}

/** The Videos sub-tab: every club match video with a link to the channel. */
export function VideosTabSection({ session, videos, setActiveVideo }: VideosTabSectionProps) {
  return (
    <section className="py-16 bg-background relative">
      <TeaserOverlay isLocked={!session}>
      <div className="container mx-auto px-4">
        <div className="text-center mb-12">
          <div className="flex items-center justify-center gap-3 mb-3">
            <div className="w-2 h-8 bg-gradient-to-b from-danger to-secondary rounded-full" />
            <h2
              className="text-3xl font-black text-foreground font-display"
            >
              Match Videos
            </h2>
          </div>
          <p className="text-muted-foreground max-w-2xl mx-auto">
            Championship points, finals and highlights from our YouTube
            channel.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {videos.map((video) => (
            <button
              key={video.id}
              className="group text-left bg-muted rounded-3xl overflow-hidden shadow-xl hover:shadow-2xl border border-border-strong transition duration-500"
              onClick={() => setActiveVideo(video)}
            >
              <div className="relative aspect-video">
                <img
                  src={`https://img.youtube.com/vi/${video.videoId}/hqdefault.jpg`}
                  alt={video.title}
                  className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                  onError={(e) => {
                    if (!e.currentTarget.src.includes("mqdefault")) {
                      e.currentTarget.src = `https://img.youtube.com/vi/${video.videoId}/mqdefault.jpg`;
                    }
                  }}
                />
                {video.tournament && (
                  <div className="absolute top-4 left-4 z-10 px-3 py-1 bg-on-media/20 hover:bg-on-media/30 backdrop-blur-md border border-on-media/30 text-on-media text-[10px] sm:text-xs font-black uppercase tracking-wider rounded-full shadow-[0_0_15px_color-mix(in_srgb,var(--color-on-media)_30%,transparent)] transition-all">
                    {video.tournament}
                  </div>
                )}
                <div className="absolute inset-0 bg-media/20 group-hover:bg-media/10 transition-colors flex items-center justify-center">
                  <div className="w-16 h-16 bg-danger/90 text-on-accent rounded-full flex items-center justify-center backdrop-blur-sm shadow-lg group-hover:scale-110 group-hover:bg-danger transition-all duration-300">
                    <Play
                      className="w-8 h-8 ml-1"
                      fill="currentColor"
                      stroke="none"
                    />
                  </div>
                </div>
              </div>
              <div className="p-7">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2 text-primary font-bold text-xs uppercase tracking-widest">
                    <PlayCircle className="w-4 h-4" />
                    {video.category || "Match Highlight"}
                  </div>
                  <a
                    href={`https://youtube.com/watch?v=${video.videoId}`}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="flex items-center gap-1.5 text-muted-foreground hover:text-danger transition-colors bg-muted/50 hover:bg-danger/10 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider"
                  >
                    <Youtube className="w-3.5 h-3.5" />
                    <span>YouTube</span>
                  </a>
                </div>
                <h3 className="text-xl font-bold text-foreground group-hover:text-primary transition-colors">
                  {video.title}
                </h3>
                {(video.chapters?.length ?? 0) > 0 && (
                  <p className="text-muted-foreground text-xs mt-2">
                    {video.chapters.length} chapter
                    {video.chapters.length !== 1 ? "s" : ""}
                  </p>
                )}
              </div>
            </button>
          ))}
        </div>

        {videos.length === 0 && (
          <div className="text-center py-12 rounded-2xl border-2 border-dashed border-border-strong">
            <p className="text-muted-foreground italic">
              New videos are being processed. Stay tuned!
            </p>
          </div>
        )}

        <div className="mt-12 text-center">
          <a
            href="https://youtube.com/@iiscbadmintonclub?si=tr_GtVnxXZpyg4T7"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-3 text-danger font-bold hover:text-danger/80 transition-colors text-lg"
          >
            <Youtube className="w-7 h-7" />
            Visit our YouTube Channel
          </a>
        </div>
      </div>
      </TeaserOverlay>
    </section>
  );
}
