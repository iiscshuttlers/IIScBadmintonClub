import type { Session } from "@supabase/supabase-js";
import { CheckCircle2 } from "lucide-react";
import { LazyImage } from "./LazyImage";
import { formatText, type UnifiedGalleryItem } from "./galleryItems";

interface GalleryMasonryGridProps {
  visibleItems: UnifiedGalleryItem[];
  isSelectionMode: boolean;
  selectedPaths: Set<string>;
  session: Session | null;
  isAdmin: boolean;
  openLightbox: (idx: number) => void;
  handleEditTitle: (item: UnifiedGalleryItem) => void;
}

/** Masonry grid of photo tiles (selection checkbox, lazy image, hover caption). */
export function GalleryMasonryGrid({
  visibleItems,
  isSelectionMode,
  selectedPaths,
  session,
  isAdmin,
  openLightbox,
  handleEditTitle,
}: GalleryMasonryGridProps) {
  return (
    <div className="columns-2 md:columns-3 lg:columns-4 gap-4">
      {visibleItems.map((item, idx) => {
        // Vary aspect ratio for true masonry feel
        const aspectClass =
          idx % 5 === 0
            ? "aspect-[3/4]"
            : idx % 5 === 3
              ? "aspect-[4/3]"
              : "aspect-square";
        return (
          <div
            key={item.id}
            className={`group relative ${aspectClass} overflow-hidden rounded-2xl cursor-pointer shadow-sm hover:shadow-xl transition-all duration-500 opacity-0 mb-4 break-inside-avoid ${isSelectionMode && selectedPaths.has(item.path) ? "ring-4 ring-danger scale-[0.98]" : ""}`}
            style={{
              animation: `fadeSlideUp 0.4s ease forwards`,
              animationDelay: `${Math.min(idx * 40, 800)}ms`,
            }}
            onClick={() => openLightbox(idx)}
          >
            {/* Selection Checkbox */}
            {isSelectionMode && session && item.url && (
              <div className="absolute top-3 left-3 z-20">
                {selectedPaths.has(item.path) ? (
                  <div className="w-6 h-6 rounded-full bg-danger text-on-accent flex items-center justify-center shadow-lg">
                    <CheckCircle2 className="w-4 h-4" />
                  </div>
                ) : (
                  <div className="w-6 h-6 rounded-full bg-media/40 border-2 border-on-media/80 text-transparent flex items-center justify-center shadow-lg backdrop-blur-sm" />
                )}
              </div>
            )}

            {/* Lazy image */}
            <LazyImage
              moduleLoader={item.loader}
              url={item.url}
              alt={item.title}
              className="w-full h-full"
            />

            {/* Hover overlay */}
            <div className="absolute inset-0 bg-media/40 backdrop-blur-sm opacity-0 group-hover:opacity-100 transition-all duration-300 flex flex-col items-center justify-center p-4 text-center">
              <div className="flex items-center gap-2">
                {!/^\d+$/.test(item.title) ? (
                  <h3 className="text-foreground font-black text-base tracking-wide drop-shadow-md line-clamp-2">
                    {item.title}
                  </h3>
                ) : isAdmin ? (
                  <h3 className="text-foreground/50 italic text-sm tracking-wide drop-shadow-md line-clamp-2">
                    No caption
                  </h3>
                ) : <div />}
                {isAdmin && item.url && (
                  <button
                    onClick={(e) => { e.stopPropagation(); handleEditTitle(item); }}
                    className="p-1.5 hover:bg-foreground/20 text-foreground/70 hover:text-foreground rounded-full transition-all shrink-0"
                    title="Edit Title"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                  </button>
                )}
              </div>
              {item.subfolder && (
                <p className="text-primary/70 font-bold text-xs mt-1 uppercase tracking-widest drop-shadow">
                  {formatText(item.subfolder)}
                </p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
