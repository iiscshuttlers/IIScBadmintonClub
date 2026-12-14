import { PlayCircle, Camera } from "lucide-react";

type GalleryTab = "albums" | "photos" | "videos";

interface GalleryTabsProps {
  activeTab: GalleryTab;
  setActiveTab: (tab: GalleryTab) => void;
}

/** Albums · Photos · Videos switcher. */
export function GalleryTabs({ activeTab, setActiveTab }: GalleryTabsProps) {
  return (
    <section className="pt-6 pb-2 bg-background/50 relative border-b border-border">
      <div className="container mx-auto px-4 flex justify-center">
        <div className="bg-card p-1.5 rounded-2xl flex gap-1 border border-border w-full sm:w-auto shadow-inner">
          <button
            onClick={() => setActiveTab("albums")}
            className={`flex-1 flex items-center justify-center gap-2 px-6 py-2 rounded-xl text-sm font-bold transition-all ${
              activeTab === "albums"
                ? "bg-muted text-info shadow-md ring-1 ring-foreground/10 scale-[1.02]"
                : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
            }`}
          >
            <Camera className="w-4 h-4" /> Albums
          </button>
          <button
            onClick={() => setActiveTab("photos")}
            className={`flex-1 flex items-center justify-center gap-2 px-6 py-2 rounded-xl text-sm font-bold transition-all ${
              activeTab === "photos"
                ? "bg-muted text-info shadow-md ring-1 ring-foreground/10 scale-[1.02]"
                : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
            }`}
          >
            <Camera className="w-4 h-4" /> Photos
          </button>
          <button
            onClick={() => setActiveTab("videos")}
            className={`flex-1 flex items-center justify-center gap-2 px-6 py-2 rounded-xl text-sm font-bold transition-all ${
              activeTab === "videos"
                ? "bg-muted text-info shadow-md ring-1 ring-foreground/10 scale-[1.02]"
                : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
            }`}
          >
            <PlayCircle className="w-4 h-4" /> Videos
          </button>
        </div>
      </div>
    </section>
  );
}
