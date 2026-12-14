import { useState, useEffect, useRef } from "react";
import { useHashTab } from "@/hooks/useHashTab";
import {
  X,
  ChevronLeft,
  ChevronRight,
  Tag,
  UserPlus,
  Search,
  Check,
  Heart,
  BellOff,
  Download,
} from "lucide-react";
import { useGalleryAlerts } from "@/hooks/useGalleryAlerts";
import { Button } from "@/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import { fetchSiteData } from "@/lib/siteData";
import { galleryService } from "@/services/galleryService";
import { fetchPlayerList } from "@/services/playerService";
import { SocialCTA } from "@/components/SocialCTA";
import { toast } from "sonner";
import { motion } from "framer-motion";
import { lazy, Suspense } from "react";
const VideoPlayerModal = lazy(() => import("@/components/VideoPlayerModal").then(mod => ({ default: mod.VideoPlayerModal })));
import { useAuth } from "@/contexts/AuthContext";
import { useConfirm } from "@/contexts/ConfirmContext";
import { useLocation } from "wouter";
import { fetchRemoteGalleryImages, saveRemoteGalleryImages, deleteRemoteGalleryImage, type RemoteGalleryItem } from "@/lib/galleryStorage";
import { GalleryUploader } from "@/components/admin/GalleryUploader";
import { useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { GalleryLightboxTags, type TagEntry } from "@/components/gallery/GalleryLightboxTags";
import { TeaserOverlay } from "@/components/TeaserOverlay";
import { formatText, type UnifiedGalleryItem } from "@/components/gallery/galleryItems";
import { GalleryTabs } from "@/components/gallery/GalleryTabs";
import { CategoryFilter } from "@/components/gallery/CategoryFilter";
import { AlbumFilterPills } from "@/components/gallery/AlbumFilterPills";
import { GalleryMasonryGrid } from "@/components/gallery/GalleryMasonryGrid";
import { AlbumVideos } from "@/components/gallery/AlbumVideos";
import { VideosTabSection } from "@/components/gallery/VideosTabSection";
import { GallerySelectionToolbar } from "@/components/gallery/GallerySelectionToolbar";

/**
 * The club gallery: albums, photos and videos. Rendered inside Club →
 * Gallery (the /legacy page was retired in the nav regroup, 21 Nov 2026;
 * Champions and Records moved to Players). Sub-tabs live in the #hash and a
 * folder filter in ?filter=, alongside Club's own ?tab=gallery.
 */
export default function Gallery() {

  const queryClient = useQueryClient();
  const { session, isAdmin, profile } = useAuth();
  const { confirm } = useConfirm();
  const [, setLocation] = useLocation();

  const initialFilter = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("filter") : null;

  const [activeTab, setActiveTab] = useHashTab(
    ["albums", "photos", "videos"] as const,
    "albums"
  );
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [likedPhotos, setLikedPhotos] = useState<Set<string>>(new Set());
  const [galleryLikes, setGalleryLikes] = useState<Record<string, string[]>>({});
  const alerts = useGalleryAlerts();

  const handleLike = async (e: React.MouseEvent, path: string) => {
    e.stopPropagation();
    if (!session?.user) {
      toast.error("You must be signed in to like photos.");
      return;
    }
    const userId = session.user.id;
    const isLikedLocally = likedPhotos.has(path) || (galleryLikes[path] || []).includes(userId);

    // Optimistic UI update
    setLikedPhotos(prev => {
      const next = new Set(prev);
      if (isLikedLocally) next.delete(path);
      else next.add(path);
      return next;
    });

    setGalleryLikes(prev => {
      const current = prev[path] || [];
      return {
        ...prev,
        [path]: isLikedLocally ? current.filter(id => id !== userId) : [...current, userId]
      };
    });

    try {
      await galleryService.toggleLike(path, userId, isLikedLocally);
    } catch (err) {
      console.error("Failed to sync like", err);
    }
  };

  // Album bell: the member's own alerts for this album (on by default).
  const handleAlbumAlert = async (e: React.MouseEvent, album: string) => {
    e.stopPropagation();
    const label = formatText(album);
    if (!alerts.signedIn) {
      toast("Sign in to get photo alerts", {
        description: `Members are notified when new photos are added to ${label}.`,
      });
      return;
    }
    if (!alerts.enabled) {
      toast("Gallery photo alerts are off", {
        description: "You turned them off in Notification settings.",
        action: {
          label: "Turn on",
          onClick: () => {
            alerts
              .setEnabled(true)
              .then(() => toast.success("Gallery photo alerts are on"))
              .catch(() => toast.error("Couldn't turn photo alerts on. Try again."));
          },
        },
      });
      return;
    }
    const next = !alerts.isOn(album);
    try {
      await alerts.setAlbum(album, next);
      if (next) {
        toast.success(`Alerts on for ${label}`, { description: "You'll be notified when new photos are added." });
      } else {
        toast(`Alerts off for ${label}`, {
          description: "You won't be notified about new photos in this album.",
          icon: <BellOff className="w-4 h-4 text-muted-foreground" />,
        });
      }
    } catch (err) {
      console.error("Failed to save album alert", err);
      toast.error(`Couldn't update alerts for ${label}. Try again.`);
    }
  };

  // Album megaphone (admins): new photos alert everyone unless muted here.
  const handleAlbumMute = async (e: React.MouseEvent, album: string) => {
    e.stopPropagation();
    if (!isAdmin) return;
    const label = formatText(album);
    const mute = !alerts.isMutedForEveryone(album);
    try {
      await alerts.setMutedForEveryone(album, mute);
      if (mute) {
        toast(`${label} muted for everyone`, {
          description: "New photos here won't alert members, except those who turn this album's bell on.",
        });
      } else {
        toast.success(`${label} alerts everyone again`, {
          description: "Members are notified when new photos are added.",
        });
      }
    } catch (err) {
      console.error("Failed to save album mute", err);
      toast.error(`Couldn't update ${label}. Try again.`);
    }
  };

  const [selectedSubfolder, setSelectedSubfolder] = useState(initialFilter || "all");
  const [tagSearch, setTagSearch] = useState("");
  const [visibleCount, setVisibleCount] = useState(20);
  const observerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setVisibleCount(20);
  }, [activeTab, selectedCategory, selectedSubfolder]);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          setVisibleCount((c) => c + 20);
        }
      },
      { rootMargin: "400px" }
    );
    if (observerRef.current) observer.observe(observerRef.current);
    return () => observer.disconnect();
  }, [activeTab, selectedCategory, selectedSubfolder]);

  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [videos, setVideos] = useState<any[]>([]);
  const [activeVideo, setActiveVideo] = useState<any | null>(null);

  // ── Admin Selection Mode ────────────────────────────────────────────────────
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [isDeleting, setIsDeleting] = useState(false);

  const toggleSelectionMode = () => {
    setIsSelectionMode(!isSelectionMode);
    setSelectedPaths(new Set());
  };

  const [galleryTags, setGalleryTags] = useState<Record<string, TagEntry[]>>({});
  const [pendingTags, setPendingTags] = useState<Record<string, TagEntry[]>>({});
  const [tagPlayers, setTagPlayers] = useState<any[]>([]);

  const [touchStart, setTouchStart] = useState<number | null>(null);
  const [touchEnd, setTouchEnd] = useState<number | null>(null);

  const minSwipeDistance = 50;

  const onTouchStart = (e: React.TouchEvent) => {
    setTouchEnd(null);
    setTouchStart(e.targetTouches[0].clientX);
  };

  const onTouchMove = (e: React.TouchEvent) => {
    setTouchEnd(e.targetTouches[0].clientX);
  };

  const onTouchEnd = () => {
    if (!touchStart || !touchEnd) return;
    const distance = touchStart - touchEnd;
    const isLeftSwipe = distance > minSwipeDistance;
    const isRightSwipe = distance < -minSwipeDistance;
    if (isLeftSwipe) navigate(1);
    if (isRightSwipe) navigate(-1);
  };

  // ── Keyboard navigation for lightbox ───────────────────────────────────────
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (selectedIndex === null) return;
      if (e.key === "Escape") {
        setSelectedIndex(null);
        setLightboxSrc(null);
      }
      if (e.key === "ArrowRight") navigate(1);
      if (e.key === "ArrowLeft") navigate(-1);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [selectedIndex]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setSelectedIndex(null);
    setLightboxSrc(null);
  }, [selectedCategory, selectedSubfolder]);

  const { data: queryVideos = [] } = useQuery({
    queryKey: ["gallery-videos"],
    queryFn: () =>
      fetchSiteData<any[]>("videos", "videos.json").then((d) => (d || []).filter((v) => !v.hidden)),
    refetchInterval: (query) => (query.state.error ? false : 120_000),
  });

  const { data: remotePhotos = [], isLoading: loadingRemote } = useQuery({
    queryKey: ["gallery-remote-photos"],
    queryFn: fetchRemoteGalleryImages,
    refetchInterval: (query) => (query.state.error ? false : 300_000), // Refetch every 5 minutes
  });

  useEffect(() => {
    if (queryVideos.length > 0) setVideos(queryVideos);
  }, [queryVideos]);

  // Load saved tags from site_data on mount
  useEffect(() => {
    fetchSiteData<Record<string, TagEntry[]>>("gallery_tags", null)
      .then((data) => { if (data) setGalleryTags(data); })
      .catch(() => {});
    fetchSiteData<Record<string, TagEntry[]>>("gallery_pending_tags", null)
      .then((data) => { if (data) setPendingTags(data); })
      .catch(() => {});
    fetchSiteData<Record<string, string[]>>("gallery_likes", null)
      .then((data) => { if (data) setGalleryLikes(data); })
      .catch(() => {});
  }, []);

  // Fetch player list lazily when lightbox first opens
  useEffect(() => {
    if (selectedIndex !== null && tagPlayers.length === 0) {
      fetchPlayerList()
        .then((data) => { if (data) setTagPlayers(data); });
    }
  }, [selectedIndex]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveTag = async (photoPath: string, player: { id: string; full_name: string }) => {
    const current = galleryTags[photoPath] || [];
    if (current.some((t) => t.id === player.id)) return;
    const updated = { ...galleryTags, [photoPath]: [...current, { id: player.id, name: player.full_name }] };
    setGalleryTags(updated);
    await galleryService.updateGalleryTags(updated);
  };

  const removeTag = async (photoPath: string, playerId: string) => {
    const updated = { ...galleryTags, [photoPath]: (galleryTags[photoPath] || []).filter((t) => t.id !== playerId) };
    setGalleryTags(updated);
    await galleryService.updateGalleryTags(updated);
  };

  const requestTag = async (photoPath: string) => {
    if (!session?.user) return;
    const currentUserPlayer = tagPlayers.find((p) => p.id === profile?.id);
    if (!currentUserPlayer) {
      toast.error("Your email is registered, but you must complete your basic profile before requesting a tag.", {
        action: {
          label: "Complete Profile",
          onClick: () => setLocation("/profile/setup"),
        },
      });
      return;
    }

    const currentPending = pendingTags[photoPath] || [];
    if (currentPending.some((t) => t.id === currentUserPlayer.id)) return;
    
    const updated = { ...pendingTags, [photoPath]: [...currentPending, { id: currentUserPlayer.id, name: currentUserPlayer.full_name }] };
    setPendingTags(updated);
    await galleryService.updatePendingTags(updated);
    toast.success("Tag request sent!");
  };

  const approveTag = async (photoPath: string, tag: TagEntry) => {
    // Add to galleryTags
    const currentTags = galleryTags[photoPath] || [];
    const updatedTags = { ...galleryTags, [photoPath]: [...currentTags, tag] };
    setGalleryTags(updatedTags);

    // Remove from pendingTags
    const currentPending = pendingTags[photoPath] || [];
    const updatedPending = { ...pendingTags, [photoPath]: currentPending.filter((t) => t.id !== tag.id) };
    setPendingTags(updatedPending);

    await galleryService.approvePendingTag(updatedTags, updatedPending);
  };

  const rejectTag = async (photoPath: string, tag: TagEntry) => {
    // Remove from pendingTags
    const currentPending = pendingTags[photoPath] || [];
    const updatedPending = { ...pendingTags, [photoPath]: currentPending.filter((t) => t.id !== tag.id) };
    setPendingTags(updatedPending);
    await galleryService.updatePendingTags(updatedPending);
  };

  const handleEditTitle = async (item: UnifiedGalleryItem) => {
    if (!item.url || !item.path) return;
    const newTitle = window.prompt("Enter new title for this photo:", item.title);
    if (!newTitle || newTitle.trim() === "" || newTitle === item.title) return;

    try {
      const currentPhotos = await fetchRemoteGalleryImages();
      const updatedPhotos = currentPhotos.map(p => 
        p.path === item.path ? { ...p, title: newTitle.trim() } : p
      );
      
      await saveRemoteGalleryImages(updatedPhotos);
      queryClient.invalidateQueries({ queryKey: ["gallery-remote-photos"] });
      toast.success("Photo title updated successfully!");
    } catch (err: any) {
      console.error("Failed to update title:", err);
      toast.error("Failed to update title: " + err.message);
    }
  };

  // ── LAZY glob (not eager) ──────────────────────────────────────────
  const imageModules = import.meta.glob("/src/assets/gallery/**/*.{png,webp}", {
    eager: false,
  }) as Record<string, () => Promise<{ default: string }>>;

  const localGalleryItems = Object.entries(imageModules).map(
    ([path, loader], index) => {
      const cleanPath = path.replace("/src/assets/gallery/", "");
      const parts = cleanPath.split("/");
      const rawCategory = parts[0];
      const category = rawCategory.charAt(0).toUpperCase() + rawCategory.slice(1);
      const subfolder = parts.length > 2 ? parts.slice(1, -1).join("/") : "";
      const filename = parts[parts.length - 1];
      const title = formatText(filename.replace(/\.[^/.]+$/, ""));
      return { id: index + 1, title, category, subfolder, loader, path: cleanPath };
    },
  );

  // Merge remote items with local items, formatting remote items to match structure
  const galleryItems: UnifiedGalleryItem[] = [
    ...localGalleryItems,
    ...remotePhotos.map((photo, index) => ({
      ...photo,
      id: localGalleryItems.length + index + 1,
    }))
  ];

  const categories = [
    { id: "all", label: "All" },
    ...Array.from(new Set(galleryItems.map((item) => item.category))).map(
      (cat) => ({
        id: cat,
        label: formatText(cat),
      }),
    ),
  ];

  const subfolders =
    selectedCategory === "all" && categories.length > 2
      ? []
      : Array.from(
          new Set(
            galleryItems
              .filter(
                (item) =>
                  (selectedCategory === "all" ||
                    item.category === selectedCategory) &&
                  item.subfolder !== "",
              )
              .map((item) => item.subfolder),
          ),
        );

  // Ensure the active filter is always visible as a pill, even if empty
  if (selectedSubfolder !== "all" && !subfolders.includes(selectedSubfolder)) {
    subfolders.push(selectedSubfolder);
  }

  // Only albums stored in site_data get new-photo alerts; bundled ones never change.
  const alertAlbums = new Set(remotePhotos.map((p) => p.subfolder).filter(Boolean));


  // Read URL params to auto-select album
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const filter = params.get("filter");
    if (filter) {
      const decoded = decodeURIComponent(filter);
      const isCategory = galleryItems.some((i) => i.category === decoded);
      if (isCategory) {
        setSelectedCategory(decoded);
        setSelectedSubfolder("all");
      } else {
        const match = galleryItems.find((i) => i.subfolder === decoded);
        if (match) {
          setSelectedCategory(match.category);
          // Small delay so state batching doesn't miss the subfolder selection
          setTimeout(() => setSelectedSubfolder(decoded), 0);
        }
      }
    }
  }, []);

  const updateUrlFilter = (filterValue: string, isSubfolder: boolean) => {
    const url = new URL(window.location.href);
    if (filterValue === "all" && !isSubfolder) {
      url.searchParams.delete("filter");
    } else {
      url.searchParams.set("filter", filterValue);
    }
    window.history.pushState({}, "", url.toString());
  };

  const filteredItems = galleryItems.filter((item) => {
    const categoryMatch =
      selectedCategory === "all" || item.category === selectedCategory;
    const subfolderMatch =
      selectedSubfolder === "all" || item.subfolder === selectedSubfolder;
    return categoryMatch && subfolderMatch;
  });

  const visibleItems = filteredItems.slice(0, visibleCount);
  
  const hasOpenedPhoto = useRef(false);
  useEffect(() => {
    if (hasOpenedPhoto.current || filteredItems.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const photoParam = params.get("photo");
    if (photoParam) {
      const decodedPath = decodeURIComponent(photoParam);
      const idx = filteredItems.findIndex(i => i.path === decodedPath);
      if (idx !== -1) {
        hasOpenedPhoto.current = true;
        setSelectedIndex(idx);
        const item = filteredItems[idx];
        if (item.url) setLightboxSrc(item.url);
        else if (item.loader) item.loader().then((mod: any) => setLightboxSrc(mod.default));
      }
    }
  }, [filteredItems]);

  const openLightbox = (idx: number) => {
    const item = filteredItems[idx];
    if (isSelectionMode && session && item.url) {
      const newSet = new Set(selectedPaths);
      if (newSet.has(item.path)) newSet.delete(item.path);
      else newSet.add(item.path);
      setSelectedPaths(newSet);
      return;
    }
    if (isSelectionMode) return; // Ignore clicks on local images during selection mode

    setSelectedIndex(idx);
    if (item.url) {
      setLightboxSrc(item.url);
    } else if (item.loader) {
      item.loader().then((mod) => setLightboxSrc(mod.default));
    }
  };

  const navigate = (dir: 1 | -1) => {
    if (selectedIndex === null) return;
    const next =
      (selectedIndex + dir + filteredItems.length) % filteredItems.length;
    setSelectedIndex(next);
    setLightboxSrc(null);
    const item = filteredItems[next];
    if (item.url) {
      setLightboxSrc(item.url);
    } else if (item.loader) {
      item.loader().then((mod) => setLightboxSrc(mod.default));
    }
  };

  return (
    <div className="min-h-screen font-sans">
      {/* Albums · Photos · Videos */}
        <GalleryTabs activeTab={activeTab} setActiveTab={setActiveTab} />

      {(activeTab === "albums" || activeTab === "photos") && (
      <section className="py-8 bg-background relative">
        <TeaserOverlay isLocked={!session}>
        <div className="container mx-auto px-4">
          {/* Main Category Filter */}
          {(activeTab === "albums" || activeTab === "photos") && categories.length > 2 && (
            <CategoryFilter
              categories={categories}
              galleryItems={galleryItems}
              selectedCategory={selectedCategory}
              setSelectedCategory={setSelectedCategory}
              setSelectedSubfolder={setSelectedSubfolder}
              updateUrlFilter={updateUrlFilter}
            />
          )}

          {/* Sub-folder Filter */}
          {(activeTab === "albums" || activeTab === "photos") && subfolders.length > 0 && (
            <AlbumFilterPills
              activeTab={activeTab}
              subfolders={subfolders}
              selectedSubfolder={selectedSubfolder}
              setSelectedSubfolder={setSelectedSubfolder}
              selectedCategory={selectedCategory}
              updateUrlFilter={updateUrlFilter}
              alertAlbums={alertAlbums}
              isAdmin={isAdmin}
              alerts={alerts}
              handleAlbumMute={handleAlbumMute}
              handleAlbumAlert={handleAlbumAlert}
            />
          )}

          {/* ── Masonry Gallery ── */}
          <GalleryMasonryGrid
            visibleItems={visibleItems}
            isSelectionMode={isSelectionMode}
            selectedPaths={selectedPaths}
            session={session}
            isAdmin={isAdmin}
            openLightbox={openLightbox}
            handleEditTitle={handleEditTitle}
          />

          {visibleCount < filteredItems.length && (
            <div ref={observerRef} className="h-20 w-full flex items-center justify-center mt-8">
              <div className="w-8 h-8 border-4 border-info border-t-transparent rounded-full animate-spin" />
            </div>
          )}

          {filteredItems.length === 0 && (
            <div className="flex flex-col items-center justify-center py-12 gap-4">
              <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center">
                <svg className="w-8 h-8 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909M3 20.25h18A2.25 2.25 0 0023.25 18v-12A2.25 2.25 0 0021 3.75H3A2.25 2.25 0 00.75 6v12A2.25 2.25 0 003 20.25z" />
                </svg>
              </div>
              <p className="text-muted-foreground font-medium">No photos in this category yet.</p>
            </div>
          )}

          {/* Videos embedded within Albums */}
          {activeTab === "albums" && videos.filter(v => {
            if (selectedCategory !== "all" && (!v.tournament || !v.tournament.toLowerCase().includes(selectedCategory.toLowerCase().replace(/[-_]/g, ' ')))) return false;
            if (selectedSubfolder !== "all" && (!v.tournament || !v.tournament.toLowerCase().includes(selectedSubfolder.toLowerCase().replace(/[-_]/g, ' ')))) return false;
            return true;
          }).length > 0 && (
            <AlbumVideos
              videos={videos}
              selectedCategory={selectedCategory}
              selectedSubfolder={selectedSubfolder}
              setActiveVideo={setActiveVideo}
            />
          )}
        </div>
        </TeaserOverlay>
      </section>
      )}

      {activeTab === "videos" && (
      <VideosTabSection session={session} videos={videos} setActiveVideo={setActiveVideo} />
      )}

      {/* Social Media */}
      {activeTab === "videos" && (
        <section className="py-16 bg-background border-t border-border">
          <div className="container mx-auto px-4 max-w-4xl">
            <SocialCTA />
          </div>
        </section>
      )}

      {/* Lightbox */}
      {selectedIndex !== null && (
        <div
          className="fixed inset-0 bg-media/95 z-[100] flex items-center justify-center backdrop-blur-sm"
          onClick={() => {
            setSelectedIndex(null);
            setLightboxSrc(null);
          }}
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
        >
          <div className="absolute top-12 md:top-6 left-1/2 -translate-x-1/2 text-on-media/75 text-sm font-medium select-none z-50">
            {selectedIndex + 1} / {filteredItems.length}
          </div>
          <button
            className="absolute top-10 md:top-4 right-2 md:right-4 text-on-media hover:text-primary transition-colors p-2 z-50"
            onClick={() => {
              setSelectedIndex(null);
              setLightboxSrc(null);
            }}
            aria-label="Close"
          >
            <X className="w-8 h-8" />
          </button>
          <button
            className="absolute left-1 md:left-3 top-1/2 -translate-y-1/2 rounded-full bg-media/40 hover:bg-media/60 backdrop-blur-sm text-on-media hover:text-primary transition-colors p-2 z-50"
            onClick={(e) => {
              e.stopPropagation();
              navigate(-1);
            }}
            aria-label="Previous"
          >
            <ChevronLeft className="w-8 h-8 md:w-10 md:h-10" />
          </button>

          {lightboxSrc ? (
            <img
              key={selectedIndex}
              src={lightboxSrc}
              alt={filteredItems[selectedIndex]?.title || ""}
              className="max-h-[85vh] max-w-[95vw] md:max-w-[85vw] rounded-lg shadow-2xl object-contain animate-in zoom-in-95 duration-200 relative z-40"
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            <div className="w-64 h-64 rounded-xl bg-on-media/10 animate-pulse relative z-40" />
          )}

          <button
            className="absolute right-1 md:right-3 top-1/2 -translate-y-1/2 rounded-full bg-media/40 hover:bg-media/60 backdrop-blur-sm text-on-media hover:text-primary transition-colors p-2 z-50"
            onClick={(e) => {
              e.stopPropagation();
              navigate(1);
            }}
            aria-label="Next"
          >
            <ChevronRight className="w-8 h-8 md:w-10 md:h-10" />
          </button>

          <div className="absolute bottom-0 left-0 right-0 px-4 pb-28 md:pb-6 pt-24 bg-gradient-to-t from-media/90 via-media/50 to-transparent z-50 flex flex-col items-center gap-2 pointer-events-none">
            <div className="pointer-events-auto flex flex-col items-center gap-2 w-full max-w-4xl">
              {selectedIndex !== null && (() => {
                const item = filteredItems[selectedIndex];
                const tags = galleryTags[item?.path] || [];
                const filteredPlayers = tagPlayers.filter((p) =>
                  p.full_name.toLowerCase().includes(tagSearch.toLowerCase())
                );
                return (
                  <>
                    <div className="flex items-center gap-3">
                      <div className="flex items-center gap-2">
                        <p className="text-on-media text-base md:text-xl font-bold tracking-wide drop-shadow-lg leading-tight text-center">
                          {item?.title}
                        </p>
                        {isAdmin && item?.url && (
                          <button
                            onClick={(e) => { e.stopPropagation(); handleEditTitle(item); }}
                            className="p-1.5 bg-on-media/10 hover:bg-on-media/20 text-on-media/80 hover:text-on-media rounded-full backdrop-blur-sm border border-on-media/20 transition-all pointer-events-auto"
                            title="Edit Title"
                          >
                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                          </button>
                        )}
                      </div>
                      {(() => {
                        const path = item?.path || "";
                        const count = galleryLikes[path]?.length || 0;
                        const isLiked = likedPhotos.has(path) || (galleryLikes[path] || []).includes(session?.user?.id || "");
                        return (
                          <div className="flex items-center gap-1.5 p-2 -mr-2">
                            <motion.button
                              onClick={(e) => handleLike(e, path)}
                              whileTap={{ scale: 0.8 }}
                              animate={isLiked ? { scale: [1, 1.4, 1] } : {}}
                              transition={{ duration: 0.3 }}
                              className="flex items-center"
                            >
                              <Heart 
                                className={`w-6 h-6 md:w-7 md:h-7 drop-shadow-lg transition-colors ${
                                  isLiked 
                                    ? "fill-danger text-danger" 
                                    : "text-on-media hover:text-danger"
                                }`} 
                              />
                            </motion.button>
                            <span className="text-on-media font-bold text-sm drop-shadow-lg min-w-[3rem] text-left">
                              {count} {count === 1 ? 'like' : 'likes'}
                            </span>
                          </div>
                        );
                      })()}
                      
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!item?.url) return;
                          const downloadUrl = item.url.replace('/upload/', '/upload/fl_attachment/');
                          const link = document.createElement('a');
                          link.href = downloadUrl;
                          link.target = "_blank";
                          link.download = item.title || "download";
                          document.body.appendChild(link);
                          link.click();
                          document.body.removeChild(link);
                        }}
                        className="ml-2 p-2 bg-on-media/10 hover:bg-on-media/20 text-on-media/90 hover:text-on-media rounded-full backdrop-blur-sm border border-on-media/20 transition-all pointer-events-auto flex items-center justify-center"
                        title="Download Image"
                      >
                        <Download className="w-5 h-5 md:w-6 md:h-6 drop-shadow-lg" />
                      </button>
                    </div>
                    {item?.subfolder && (
                      <p className="text-on-media/75 font-semibold text-xs uppercase tracking-widest drop-shadow-md">
                        {formatText(item.subfolder)}
                      </p>
                    )}

                  {/* Extracted Tagging Component */}
                  <GalleryLightboxTags
                    key={item?.path}
                    itemPath={item?.path || ""}
                    tags={tags}
                    pendingTags={pendingTags[item?.path] || []}
                    session={session}
                    isAdmin={isAdmin}
                    currentUserProfile={profile}
                    tagPlayers={tagPlayers}
                    setLocation={setLocation}
                    removeTag={removeTag}
                    approveTag={approveTag}
                    rejectTag={rejectTag}
                    requestTag={requestTag}
                    saveTag={saveTag}
                  />

                  {/* Remove Button for Remote Photos */}
                  {isAdmin && item?.url && (
                      <button
                        className="flex items-center gap-1.5 text-on-media/75 hover:text-on-media text-xs font-bold px-3 py-1.5 rounded-full border border-on-media/25 hover:border-danger hover:bg-danger/30 transition-all"
                        onClick={async (e) => {
                          e.stopPropagation();
                          const ok = await confirm({
                            title: "Remove Photo?",
                            description: "Are you sure you want to remove this photo from the gallery?",
                            confirmLabel: "Remove",
                            confirmVariant: "danger"
                          });
                          if (ok) {
                            try {
                              await deleteRemoteGalleryImage(item.path);
                              toast.success("Photo removed from gallery");
                              setSelectedIndex(null);
                              setLightboxSrc(null);
                              queryClient.invalidateQueries({ queryKey: ["gallery-remote-photos"] });
                            } catch (err) {
                              toast.error("Failed to remove photo");
                            }
                          }
                        }}
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </button>
                    )}
                  <p className="text-on-media/60 text-[10px] mt-1 hidden sm:block">
                    ← → to navigate &nbsp;·&nbsp; Esc to close
                  </p>
                </>
              );
            })()}
            </div>
          </div>
        </div>
      )}

      {/* Video player modal */}
      {activeVideo && (
        <Suspense fallback={null}>
          <VideoPlayerModal
            video={activeVideo}
            onClose={() => setActiveVideo(null)}
          />
        </Suspense>
      )}
      {/* Admin Uploader */}
      {session && <GalleryUploader remotePhotos={remotePhotos} />}

      {/* Admin Bulk Selection Toolbar */}
      {session && (activeTab === "albums" || activeTab === "photos") && (
        <GallerySelectionToolbar
          isSelectionMode={isSelectionMode}
          selectedPaths={selectedPaths}
          setSelectedPaths={setSelectedPaths}
          filteredItems={filteredItems}
          isDeleting={isDeleting}
          setIsDeleting={setIsDeleting}
          setIsSelectionMode={setIsSelectionMode}
          toggleSelectionMode={toggleSelectionMode}
          confirm={confirm}
          queryClient={queryClient}
        />
      )}
    </div>
  );
}

