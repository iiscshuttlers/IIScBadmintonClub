import type { QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useConfirm } from "@/contexts/ConfirmContext";
import { deleteRemoteGalleryImages } from "@/lib/galleryStorage";
import { type UnifiedGalleryItem } from "./galleryItems";

interface SelectionToolbarProps {
  isSelectionMode: boolean;
  selectedPaths: Set<string>;
  setSelectedPaths: (paths: Set<string>) => void;
  filteredItems: UnifiedGalleryItem[];
  isDeleting: boolean;
  setIsDeleting: (deleting: boolean) => void;
  setIsSelectionMode: (on: boolean) => void;
  toggleSelectionMode: () => void;
  confirm: ReturnType<typeof useConfirm>["confirm"];
  queryClient: QueryClient;
}

/** Admin bulk selection toolbar: select all / delete selected remote photos. */
export function GallerySelectionToolbar({
  isSelectionMode,
  selectedPaths,
  setSelectedPaths,
  filteredItems,
  isDeleting,
  setIsDeleting,
  setIsSelectionMode,
  toggleSelectionMode,
  confirm,
  queryClient,
}: SelectionToolbarProps) {
  return (
    <div className="fixed bottom-24 sm:bottom-6 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3">
      {isSelectionMode ? (
        <div className="bg-card text-foreground px-6 py-3 rounded-full shadow-2xl flex items-center gap-4 animate-in slide-in-from-bottom-5">
          <span className="font-bold">{selectedPaths.size} selected</span>
          <button
            className="text-primary hover:text-primary/70 font-bold transition flex items-center gap-2 text-sm whitespace-nowrap"
            onClick={() => {
              const remotePaths = filteredItems.filter(i => i.url).map(i => i.path);
              if (selectedPaths.size === remotePaths.length && remotePaths.length > 0) {
                setSelectedPaths(new Set());
              } else {
                setSelectedPaths(new Set(remotePaths));
              }
            }}
          >
            {selectedPaths.size > 0 && selectedPaths.size === filteredItems.filter(i => i.url).length ? "Deselect All" : "Select All"}
          </button>
          <div className="w-px h-6 bg-muted-strong" />
          <button
            className="text-danger hover:text-danger/80 font-bold transition flex items-center gap-2 disabled:opacity-50 whitespace-nowrap"
            disabled={selectedPaths.size === 0 || isDeleting}
            onClick={async () => {
              const ok = await confirm({
                title: "Delete Images?",
                description: `Are you sure you want to permanently delete ${selectedPaths.size} selected images? This cannot be undone.`,
                confirmLabel: "Delete Images",
                confirmVariant: "danger"
              });
              if (ok) {
                setIsDeleting(true);
                try {
                  await deleteRemoteGalleryImages(Array.from(selectedPaths));
                  toast.success(`Deleted ${selectedPaths.size} images!`);
                  setIsSelectionMode(false);
                  setSelectedPaths(new Set());
                  queryClient.invalidateQueries({ queryKey: ["gallery-remote-photos"] });
                } catch (err) {
                  toast.error("Failed to delete images.");
                } finally {
                  setIsDeleting(false);
                }
              }
            }}
          >
            {isDeleting ? "Deleting..." : "Delete Selected"}
          </button>
          <button
            className="text-muted-foreground hover:text-foreground transition font-medium ml-2"
            onClick={toggleSelectionMode}
          >
            Cancel
          </button>
        </div>
      ) : (
        <button
          className="bg-card/80 hover:bg-card backdrop-blur-md text-foreground px-6 py-3 rounded-full shadow-2xl font-bold transition-all hover:scale-105 active:scale-95"
          onClick={toggleSelectionMode}
        >
          Select Photos
        </button>
      )}
    </div>
  );
}
