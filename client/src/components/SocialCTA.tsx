/**
 * Shared "Follow / Stay Informed" social CTA block.
 * Used on Announcements, Gallery, and Contact pages.
 * Pass variant="compact" for the small inline layout (Gallery bottom).
 */
import { Instagram, Youtube } from "@/components/ui/brandIcons";

interface SocialCTAProps {
  variant?: "card" | "compact";
  /** Override the Instagram handle shown (default: @badminton.iisc) */
  instagramHandle?: string;
}

export function SocialCTA({
  variant = "card",
  instagramHandle = "@badminton.iisc",
}: SocialCTAProps) {
  const instagramUrl = "https://www.instagram.com/badminton.iisc/";
  const youtubeUrl =
    "https://youtube.com/@iiscbadmintonclub?si=tr_GtVnxXZpyg4T7";

  if (variant === "compact") {
    return (
      <div className="flex flex-col sm:flex-row justify-center items-center gap-4">
        <a
          href={instagramUrl}
          target="_blank"
          rel="noreferrer"
          className="w-full sm:w-auto flex items-center justify-center gap-3 bg-gradient-to-r from-individual to-secondary text-on-accent px-6 py-3.5 rounded-full font-bold shadow-lg hover:shadow-individual/30 hover:-translate-y-0.5 transition-all duration-300"
        >
          <Instagram className="w-5 h-5" />
          {instagramHandle}
        </a>
        <a
          href={youtubeUrl}
          target="_blank"
          rel="noreferrer"
          className="w-full sm:w-auto flex items-center justify-center gap-3 bg-danger hover:bg-danger/90 text-on-accent px-6 py-3.5 rounded-full font-bold shadow-lg hover:shadow-danger/30 hover:-translate-y-0.5 transition-all duration-300"
        >
          <Youtube className="w-5 h-5" />
          YouTube
        </a>
      </div>
    );
  }

  // card variant — dark gradient card with hero-pattern
  return (
    <div className="bg-gradient-to-br from-success to-primary text-on-accent p-4 md:p-6 rounded-3xl shadow-xl relative overflow-hidden isolate">
      <div className="absolute inset-0 hero-pattern" />
      <div className="relative z-10">
        {/* Text sits on the success→primary gradient, so it uses on-accent
            (the per-theme ink for accent surfaces), not foreground/success. */}
        <h2 className="text-2xl font-black mb-2 text-on-accent font-display">
          Follow Our Journey
        </h2>
        <p className="text-on-accent text-sm font-medium mb-4 max-w-lg">
          Catch the latest match highlights, event photos, and community moments
          on our social channels.
        </p>

        <div className="flex flex-wrap gap-3">
          <a
            href={instagramUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 bg-gradient-to-r from-individual to-secondary hover:from-individual/90 hover:to-secondary/90 text-on-accent font-bold px-5 py-2.5 rounded-xl text-sm transition-all hover:-translate-y-0.5 shadow-md"
          >
            <Instagram className="w-4 h-4" />
            Follow on Instagram
          </a>
          <a
            href={youtubeUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 bg-danger hover:bg-danger/90 text-on-accent font-bold px-5 py-2.5 rounded-xl text-sm transition-all hover:-translate-y-0.5 shadow-md"
          >
            <Youtube className="w-4 h-4" />
            YouTube Channel
          </a>
        </div>
      </div>
    </div>
  );
}
