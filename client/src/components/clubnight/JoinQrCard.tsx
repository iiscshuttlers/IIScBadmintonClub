import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy, Printer, QrCode, Share2 } from "lucide-react";
import { myEntryPath } from "@/lib/tournamentRoutes";
import { posterHtml, publicLink } from "@/lib/registration/poster";
import { CLUB_NIGHT_CATEGORY_LABELS } from "@/lib/clubNight";
import { formatDate, todayIST } from "@/lib/dates";

/** The join link players scan: "My entry" on the public site (the app opens it via App Links). */
export function clubNightJoinLink(tournamentId: string): string {
  return publicLink(myEntryPath(tournamentId));
}

const btn = "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-border-strong bg-card px-3 text-sm font-bold text-foreground";

/**
 * Big QR code + link for players to join tonight's Club Night. Uses the same
 * My entry link and printable poster as the registration share kit.
 */
export function JoinQrCard({ tournamentId, name, categories }: { tournamentId: string; name: string; categories: string[] }) {
  const link = clubNightJoinLink(tournamentId);
  const [svg, setSvg] = useState<string | null>(null);

  useEffect(() => {
    let off = false;
    import("qrcode")
      .then(({ toString }) => toString(link, { type: "svg", errorCorrectionLevel: "M", margin: 1 }))
      .then((s) => !off && setSvg(s))
      .catch(() => !off && setSvg(null));
    return () => {
      off = true;
    };
  }, [link]);

  const share = async () => {
    const text = `${name}: join in the app, the draw is made on the spot. ${link}`;
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        toast.success("Copied: paste it into WhatsApp");
      }
    } catch {
      /* share sheet closed */
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Link copied");
    } catch {
      toast.error("Couldn't copy the link");
    }
  };

  const poster = () => {
    if (!svg) return;
    const html = posterHtml({
      tournament: name,
      dates: formatDate(todayIST(), { weekday: "long" }),
      categories: categories.map((c) => ({ label: CLUB_NIGHT_CATEGORY_LABELS[c] ?? c })),
      link,
      qrSvg: svg,
    });
    const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    const win = window.open(url, "_blank", "noopener");
    if (!win) {
      // Pop-ups blocked (or the app's webview): save the page; it prints from any browser.
      const a = document.createElement("a");
      a.href = url;
      a.download = `club-night-poster.html`;
      a.click();
    }
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  return (
    <section className="space-y-3 rounded-3xl border border-border bg-card p-4 sm:p-5" aria-label="Join with a QR code" data-testid="club-night-qr">
      <h2 className="flex items-center gap-2 text-base font-black text-foreground">
        <QrCode className="h-5 w-5 text-primary" aria-hidden /> Scan to join tonight
      </h2>
      <div className="mx-auto aspect-square w-full max-w-[18rem] overflow-hidden rounded-2xl border border-border-strong sm:max-w-[22rem]">
        {svg ? (
          // The SVG comes from the qrcode library for our own link, never from user text.
          <div className="h-full w-full [&>svg]:h-full [&>svg]:w-full" role="img" aria-label="QR code to join" dangerouslySetInnerHTML={{ __html: svg }} />
        ) : (
          <div className="h-full w-full animate-pulse bg-muted" aria-hidden />
        )}
      </div>
      <p className="break-all text-center text-xs text-muted-foreground">{link}</p>
      <p className="text-center text-sm text-soft">Players sign in, tick their events and join. Doubles players can join alone: you can pair them before the draw.</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <button type="button" onClick={() => void share()} className={btn}>
          <Share2 className="h-4 w-4" aria-hidden /> Share link
        </button>
        <button type="button" onClick={() => void copy()} className={btn}>
          <Copy className="h-4 w-4" aria-hidden /> Copy link
        </button>
        <button type="button" onClick={poster} disabled={!svg} className={`${btn} disabled:opacity-50`}>
          <Printer className="h-4 w-4" aria-hidden /> Print poster
        </button>
      </div>
    </section>
  );
}
