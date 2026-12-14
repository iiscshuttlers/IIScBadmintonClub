/**
 * "Add my matches to your calendar": a live calendar link (webcal) that
 * calendar apps check on their own, so moved or cancelled matches update
 * without the player doing anything. Hidden until the database change is
 * applied (see calendarFeedService).
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Capacitor } from "@capacitor/core";
import { Share } from "@capacitor/share";
import { CalendarPlus, Copy, ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useConfirm } from "@/contexts/ConfirmContext";
import { calendarFeedUrl, googleCalendarUrl, webcalUrl } from "./calendarFeed";
import { CalendarFeedUnavailableError, fetchMyCalendarToken, requestCalendarToken, type CalendarTokenState } from "./calendarFeedService";

const btn =
  "inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-black transition disabled:opacity-50";

export function CalendarFeedCard({ playerId }: { playerId: string | null | undefined }) {
  const qc = useQueryClient();
  const { confirm } = useConfirm();
  const key = ["calendar-feed-token", playerId ?? null];
  const q = useQuery({
    queryKey: key,
    queryFn: () => fetchMyCalendarToken(playerId!),
    enabled: !!playerId,
    staleTime: 5 * 60_000,
    // The link is a credential: keep it out of the persisted cache.
    meta: { persist: false },
  });
  const [hidden, setHidden] = useState(false);
  const make = useMutation({
    mutationFn: (reset: boolean) => requestCalendarToken(reset),
    onSuccess: (token, reset) => {
      qc.setQueryData<CalendarTokenState>(key, { available: true, token });
      toast.success(reset ? "New link made. Subscribe again with it; the old one has stopped working." : "Your calendar link is ready");
    },
    onError: (e) => {
      if (e instanceof CalendarFeedUnavailableError) setHidden(true);
      else toast.error(e instanceof Error ? e.message : "Couldn't make your calendar link");
    },
  });

  if (!playerId || hidden || !q.data?.available) return null;

  const token = q.data.token;
  const feed = token ? calendarFeedUrl(import.meta.env.VITE_SUPABASE_URL, token) : null;

  const copy = async () => {
    if (!feed) return;
    try {
      await navigator.clipboard.writeText(feed);
      toast.success("Link copied. Paste it into your calendar app's \"Add calendar from URL\".");
    } catch {
      if (Capacitor.isNativePlatform()) {
        await Share.share({ title: "My matches calendar", url: feed, dialogTitle: "Share your calendar link" }).catch(() => undefined);
      } else {
        toast.error("Couldn't copy. Press and hold the link below to copy it.");
      }
    }
  };

  const reset = async () => {
    const ok = await confirm({
      title: "Make a new link?",
      description: "Calendars using the old link stop getting your matches. You'll need to subscribe again with the new one.",
      confirmLabel: "Make a new link",
      confirmVariant: "danger",
    });
    if (ok) make.mutate(true);
  };

  return (
    <section aria-labelledby="calendar-feed-title" className="rounded-3xl border border-border bg-card p-4 shadow-sm sm:p-5" data-testid="calendar-feed-card">
      <h2 id="calendar-feed-title" className="flex items-center gap-2 text-base font-black text-foreground">
        <CalendarPlus className="h-5 w-5 shrink-0 text-primary" aria-hidden /> Add my matches to your calendar
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Your match times show up in your calendar app, and the calendar updates itself when a time or court changes.
      </p>

      {!feed ? (
        <button
          type="button"
          disabled={make.isPending}
          onClick={() => make.mutate(false)}
          className={`${btn} mt-3 w-full bg-primary text-primary-foreground sm:w-auto`}
        >
          {make.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <CalendarPlus className="h-4 w-4" aria-hidden />}
          Get my calendar link
        </button>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <a href={webcalUrl(feed)} className={`${btn} bg-primary text-primary-foreground`}>
              <CalendarPlus className="h-4 w-4" aria-hidden /> Subscribe
            </a>
            <a href={googleCalendarUrl(feed)} target="_blank" rel="noopener noreferrer" className={`${btn} border border-border-strong text-foreground hover:bg-muted`}>
              <ExternalLink className="h-4 w-4" aria-hidden /> Google Calendar
            </a>
            <button type="button" onClick={() => void copy()} className={`${btn} border border-border-strong text-foreground hover:bg-muted`}>
              <Copy className="h-4 w-4" aria-hidden /> Copy link
            </button>
          </div>
          <input
            readOnly
            value={feed}
            aria-label="Your calendar link"
            onFocus={(e) => e.currentTarget.select()}
            className="mt-2 w-full min-w-0 rounded-xl border border-border bg-muted px-3 py-2 font-mono text-xs text-soft outline-none"
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <p className="min-w-0 flex-1 text-xs text-muted-foreground">
              Keep this link to yourself: anyone with it can see your match times.
            </p>
            <button
              type="button"
              disabled={make.isPending}
              onClick={() => void reset()}
              className="inline-flex min-h-[44px] items-center gap-1.5 px-1 text-xs font-black text-primary disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${make.isPending ? "animate-spin" : ""}`} aria-hidden /> Make a new link
            </button>
          </div>
        </>
      )}
    </section>
  );
}
