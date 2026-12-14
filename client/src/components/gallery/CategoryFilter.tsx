import { type UnifiedGalleryItem } from "./galleryItems";

interface CategoryFilterProps {
  categories: { id: string; label: string }[];
  galleryItems: UnifiedGalleryItem[];
  selectedCategory: string;
  setSelectedCategory: (category: string) => void;
  setSelectedSubfolder: (sub: string) => void;
  updateUrlFilter: (filterValue: string, isSubfolder: boolean) => void;
}

/** Top-level category pills with photo counts. */
export function CategoryFilter({
  categories,
  galleryItems,
  selectedCategory,
  setSelectedCategory,
  setSelectedSubfolder,
  updateUrlFilter,
}: CategoryFilterProps) {
  return (
    <div className="flex flex-wrap gap-3 justify-center mb-8">
      {categories.map((cat) => {
        const count =
          cat.id === "all"
            ? galleryItems.length
            : galleryItems.filter((i) => i.category === cat.id).length;
        return (
          <button
            key={cat.id}
            onClick={() => {
              setSelectedCategory(cat.id);
              setSelectedSubfolder("all");
              updateUrlFilter(cat.id, false);
            }}
            className={`px-6 py-2 rounded-full font-bold transition-all duration-300 flex items-center gap-2 ${
              selectedCategory === cat.id
                ? "bg-primary text-primary-foreground shadow-lg scale-105"
                : "bg-muted text-soft hover:bg-muted-strong"
            }`}
          >
            {cat.label}
            <span
              className={`text-xs font-black px-1.5 py-0.5 rounded-full ${selectedCategory === cat.id ? "bg-current/15" : "bg-muted-strong text-current"}`}
            >
              {count}
            </span>
          </button>
        );
      })}
    </div>
  );
}
