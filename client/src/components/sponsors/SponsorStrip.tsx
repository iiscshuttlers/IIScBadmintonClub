import { useState } from "react";
import { useTournamentSponsors } from "@/hooks/queries/useTournamentSponsors";
import type { Sponsor } from "@/lib/sponsors";
import { cn } from "@/lib/utils";

/**
 * A calm row of a tournament's sponsors. Renders nothing when there are none.
 *
 * - "page": public pages (tournament, recap): small heading, logos link out.
 * - "screen": TV, venue, next-up and ceremony footers: one quiet row, no links
 *   (kiosk screens), never taller than the footer it sits in.
 * - "print": paper; logos and names only.
 *
 * Logos sit on an always-white plate (`bg-on-media`) so dark logos stay
 * readable in the dark themes and transparent ones in every theme.
 */
export type SponsorStripVariant = "page" | "screen" | "print";

export function SponsorStrip({
  sponsors,
  variant = "page",
  heading = "Supported by",
  className,
}: {
  sponsors: readonly Sponsor[];
  variant?: SponsorStripVariant;
  heading?: string | null;
  className?: string;
}) {
  if (sponsors.length === 0) return null;
  const screen = variant === "screen";
  const print = variant === "print";
  return (
    <section
      aria-label="Sponsors"
      data-testid="sponsor-strip"
      className={cn(
        screen ? "flex min-w-0 items-center justify-center gap-3" : "space-y-2",
        variant === "page" && "rounded-3xl border border-border bg-card px-4 py-3 shadow-sm",
        print && "print-avoid-break",
        className,
      )}
    >
      {heading && (
        <p
          className={cn(
            "font-black uppercase tracking-wider text-muted-foreground",
            screen ? "shrink-0 text-[10px] md:text-xs" : "text-[11px]",
          )}
        >
          {heading}
        </p>
      )}
      <ul
        className={cn(
          "flex min-w-0 items-center",
          screen ? "flex-nowrap gap-3 overflow-hidden md:gap-5" : "flex-wrap gap-x-4 gap-y-2",
        )}
      >
        {sponsors.map((s) => (
          <li key={s.id} className="min-w-0 shrink-0">
            {variant === "page" && s.website_url ? (
              <a
                href={s.website_url}
                target="_blank"
                rel="noopener noreferrer"
                className="group inline-flex min-h-[44px] items-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                aria-label={`${s.name}${s.label ? `, ${s.label}` : ""} (opens their website)`}
              >
                <SponsorMark sponsor={s} variant={variant} />
              </a>
            ) : (
              <SponsorMark sponsor={s} variant={variant} />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function SponsorMark({ sponsor, variant }: { sponsor: Sponsor; variant: SponsorStripVariant }) {
  const [broken, setBroken] = useState(false);
  const screen = variant === "screen";
  const logo = sponsor.logo_url && !broken ? sponsor.logo_url : null;
  return (
    <span className={cn("inline-flex items-center gap-2", screen && "max-w-[14rem]")}>
      {logo ? (
        <span
          className={cn(
            "inline-flex shrink-0 items-center justify-center rounded-lg border border-border bg-on-media",
            screen ? "h-9 px-2 md:h-11" : variant === "print" ? "h-10 px-1" : "h-10 px-2",
          )}
        >
          <img
            src={logo}
            alt={sponsor.name}
            loading="lazy"
            decoding="async"
            onError={() => setBroken(true)}
            className={cn("w-auto object-contain", screen ? "h-7 max-w-[8rem] md:h-9" : "h-8 max-w-[7.5rem]")}
          />
        </span>
      ) : null}
      {(!logo || sponsor.label) && (
        <span className="min-w-0 leading-tight">
          {!logo && (
            <span
              className={cn(
                "block truncate font-black",
                screen ? "text-sm text-soft md:text-base" : "text-sm text-foreground",
              )}
            >
              {sponsor.name}
            </span>
          )}
          {sponsor.label && (
            <span className="block truncate text-[11px] font-bold text-muted-foreground">{sponsor.label}</span>
          )}
        </span>
      )}
    </span>
  );
}

/**
 * The strip for one tournament, loading its own sponsors: one line to drop
 * into a page. `wrapperClassName` sets the page's container.
 */
export function TournamentSponsorStrip({
  tournamentId,
  variant = "page",
  heading,
  className,
  wrapperClassName,
}: {
  tournamentId: string | null | undefined;
  variant?: SponsorStripVariant;
  heading?: string | null;
  className?: string;
  wrapperClassName?: string;
}) {
  const sponsors = useTournamentSponsors(tournamentId);
  if (sponsors.length === 0) return null;
  const strip = <SponsorStrip sponsors={sponsors} variant={variant} heading={heading} className={className} />;
  return wrapperClassName ? <div className={wrapperClassName}>{strip}</div> : strip;
}
