import { Play } from "lucide-react";

interface AlbumVideosProps {
  videos: any[];
  selectedCategory: string;
  selectedSubfolder: string;
  setActiveVideo: (video: any | null) => void;
}

/** Match videos for the selected album, shown under its photos. */
export function AlbumVideos({ videos, selectedCategory, selectedSubfolder, setActiveVideo }: AlbumVideosProps) {
  return (
    <div className="mt-12 animate-in fade-in slide-in-from-bottom-4">
      <div className="flex items-center gap-3 mb-8">
        <div className="w-2 h-8 bg-gradient-to-b from-danger to-secondary rounded-full" />
        <h2 className="text-3xl font-black text-foreground">
          Match Videos
        </h2>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {videos.filter(v => {
          if (selectedCategory !== "all" && (!v.tournament || !v.tournament.toLowerCase().includes(selectedCategory.toLowerCase().replace(/[-_]/g, ' ')))) return false;
          if (selectedSubfolder !== "all" && (!v.tournament || !v.tournament.toLowerCase().includes(selectedSubfolder.toLowerCase().replace(/[-_]/g, ' ')))) return false;
          return true;
        }).map((video) => (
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
              />
              {video.tournament && (
                <div className="absolute top-4 left-4 z-10 px-3 py-1 bg-on-media/20 hover:bg-on-media/30 backdrop-blur-md border border-on-media/30 text-on-media text-[10px] sm:text-xs font-black uppercase tracking-wider rounded-full shadow-[0_0_15px_color-mix(in_srgb,var(--color-on-media)_30%,transparent)] transition-all">
                  {video.tournament}
                </div>
              )}
              <div className="absolute inset-0 bg-media/20 group-hover:bg-media/10 transition-colors flex items-center justify-center">
                <div className="w-16 h-16 bg-danger/90 text-on-accent rounded-full flex items-center justify-center backdrop-blur-sm shadow-lg group-hover:scale-110 group-hover:bg-danger transition-all duration-300">
                  <Play className="w-8 h-8 ml-1" fill="currentColor" stroke="none" />
                </div>
              </div>
            </div>
            <div className="p-5 sm:p-7">
              <h3 className="text-lg sm:text-xl font-bold text-foreground group-hover:text-primary transition-colors line-clamp-2">
                {video.title}
              </h3>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
