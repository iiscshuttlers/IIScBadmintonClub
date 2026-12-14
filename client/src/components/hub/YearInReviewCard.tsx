import { Link } from "wouter";
import { ChevronRight, Sparkles } from "lucide-react";
import { featuredReviewYear, yearReviewPath } from "@/lib/yearInReview";

/**
 * Club page entry to the year in review (season awards included): this
 * year's from December, last year's through January, hidden the rest of the
 * year.
 */
export function YearInReviewCard() {
  const year = featuredReviewYear();
  if (year == null) return null;
  return (
    <Link
      href={yearReviewPath(year)}
      className="flex min-h-[44px] items-center gap-3 rounded-2xl bg-hero p-4 text-hero-foreground shadow-lg hover:opacity-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-hero-accent text-hero-accent-foreground">
        <Sparkles className="h-5 w-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-black">{year} in review</span>
        <span className="block text-xs text-hero-muted">Season awards, champions, upsets and climbers.</span>
      </span>
      <ChevronRight className="h-5 w-5 shrink-0" aria-hidden />
    </Link>
  );
}
