import { useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, HeartHandshake, ImagePlus, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import { CollapsibleSection } from "@/components/ui/CollapsibleSection";
import { useConfirm } from "@/contexts/ConfirmContext";
import { sponsorsKey } from "@/hooks/queries/useTournamentSponsors";
import {
  SPONSOR_LIMITS,
  checkSponsorDraft,
  moveSponsor,
  nextSortOrder,
  websiteHost,
  type Sponsor,
  type SponsorDraft,
} from "@/lib/sponsors";
import {
  createSponsor,
  deleteSponsor,
  fetchTournamentSponsors,
  removeSponsorLogo,
  saveSponsorOrder,
  updateSponsor,
  uploadSponsorLogo,
} from "@/services/tournament/sponsors";
import { fetchCheersEnabled, setCheersEnabled } from "@/services/tournament/cheers";
import { cn } from "@/lib/utils";

const inputCls =
  "w-full px-3 py-2.5 rounded-xl border border-border-strong bg-muted text-foreground text-sm outline-none focus:ring-2 focus:ring-primary transition";
const labelCls = "block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5";

/**
 * Settings → "Sponsors & cheers" (migrations 20261222140000 / 150000).
 * Sponsors: name, optional label, website and logo, in the organiser's
 * order; shown on the public page, screens, certificates, recap, print-outs
 * and ceremony. Cheers: one switch (default on). Each part hides itself
 * until its migration is applied; the whole section hides if neither is.
 */
export function TournamentSponsorsSection({ tournament }: { tournament: { id: string } }) {
  const tid = tournament.id;
  const sponsorsQ = useQuery({
    queryKey: sponsorsKey(tid),
    queryFn: () => fetchTournamentSponsors(tid),
    staleTime: 60_000,
  });
  const cheersQ = useQuery({
    queryKey: ["tournament_cheers_enabled", tid],
    queryFn: () => fetchCheersEnabled(tid),
    staleTime: 60_000,
  });

  const sponsorsOn = sponsorsQ.data?.available === true;
  const cheersOn = typeof cheersQ.data === "boolean";
  if (!sponsorsOn && !cheersOn) return null;

  const count = sponsorsQ.data?.sponsors.length ?? 0;
  const summary = [
    sponsorsOn ? (count === 0 ? "No sponsors" : `${count} sponsor${count === 1 ? "" : "s"}`) : null,
    cheersOn ? (cheersQ.data ? "cheers on" : "cheers off") : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <CollapsibleSection
      title={sponsorsOn && cheersOn ? "Sponsors & cheers" : sponsorsOn ? "Sponsors" : "Live cheers"}
      icon={<HeartHandshake />}
      summary={summary}
    >
      <div className="space-y-6">
        {sponsorsOn && <SponsorsEditor tournamentId={tid} sponsors={sponsorsQ.data?.sponsors ?? []} />}
        {cheersOn && <CheersSwitch tournamentId={tid} enabled={cheersQ.data === true} divider={sponsorsOn} />}
      </div>
    </CollapsibleSection>
  );
}

function CheersSwitch({ tournamentId, enabled, divider }: { tournamentId: string; enabled: boolean; divider: boolean }) {
  const qc = useQueryClient();
  const [saving, setSaving] = useState(false);
  const toggle = async (next: boolean) => {
    setSaving(true);
    try {
      await setCheersEnabled(tournamentId, next);
      qc.setQueryData(["tournament_cheers_enabled", tournamentId], next);
      void qc.invalidateQueries({ queryKey: ["tournament-route", tournamentId] });
      toast.success(next ? "Cheers are on" : "Cheers are off");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className={divider ? "pt-4 border-t border-border" : undefined}>
      <label className="flex items-start gap-3 cursor-pointer">
        <input
          type="checkbox"
          checked={enabled}
          disabled={saving}
          onChange={(e) => void toggle(e.target.checked)}
          className="w-5 h-5 accent-primary rounded border-border-strong mt-0.5"
        />
        <div>
          <span className="text-sm font-bold text-soft flex items-center gap-1.5">
            Live cheers {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />}
          </span>
          <span className="text-xs text-muted-foreground block">
            While a match is live, signed-in members can tap 👏 or 🔥 for either side. Counts show on the match page and,
            small, on the TV and venue screens.
          </span>
        </div>
      </label>
    </div>
  );
}

const EMPTY_DRAFT: SponsorDraft = { name: "", label: "", website: "" };

function SponsorsEditor({ tournamentId, sponsors }: { tournamentId: string; sponsors: Sponsor[] }) {
  const qc = useQueryClient();
  const { confirm } = useConfirm();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: sponsorsKey(tournamentId) });

  const move = async (id: string, dir: -1 | 1) => {
    const { changed } = moveSponsor(sponsors, id, dir);
    if (!changed.length) return;
    setBusy(true);
    try {
      await saveSponsorOrder(changed);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save the order");
    } finally {
      await refresh();
      setBusy(false);
    }
  };

  const remove = async (s: Sponsor) => {
    const ok = await confirm({
      title: `Remove ${s.name}?`,
      description: "They disappear from the tournament page, screens, certificates and print-outs.",
      confirmLabel: "Remove",
      confirmVariant: "danger",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await deleteSponsor(s);
      toast.success("Sponsor removed");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't remove the sponsor");
    } finally {
      await refresh();
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <h4 className="text-sm font-black text-foreground">Sponsors</h4>
        <p className="text-xs text-muted-foreground">
          Shown quietly on the public tournament page, the TV and venue screens, certificates, recaps, print-outs and the
          prize ceremony. With no sponsors, nothing is shown.
        </p>
      </div>

      {sponsors.length > 0 && (
        <ul className="space-y-2">
          {sponsors.map((s, i) =>
            editing === s.id ? (
              <li key={s.id}>
                <SponsorForm
                  tournamentId={tournamentId}
                  sponsor={s}
                  sortOrder={s.sort_order}
                  onDone={() => {
                    setEditing(null);
                    void refresh();
                  }}
                />
              </li>
            ) : (
              <li key={s.id} className="flex items-center gap-3 rounded-xl border border-border bg-card/50 p-2.5">
                <LogoThumb sponsor={s} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-black text-foreground">{s.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {[s.label, websiteHost(s.website_url)].filter(Boolean).join(" · ") || "No label or website"}
                  </p>
                </div>
                <div className="flex shrink-0 items-center">
                  <IconButton label={`Move ${s.name} up`} disabled={busy || i === 0} onClick={() => void move(s.id, -1)}>
                    <ArrowUp className="w-4 h-4" />
                  </IconButton>
                  <IconButton
                    label={`Move ${s.name} down`}
                    disabled={busy || i === sponsors.length - 1}
                    onClick={() => void move(s.id, 1)}
                  >
                    <ArrowDown className="w-4 h-4" />
                  </IconButton>
                  <IconButton label={`Edit ${s.name}`} disabled={busy || editing !== null} onClick={() => setEditing(s.id)}>
                    <Pencil className="w-4 h-4" />
                  </IconButton>
                  <IconButton label={`Remove ${s.name}`} disabled={busy} onClick={() => void remove(s)} danger>
                    <Trash2 className="w-4 h-4" />
                  </IconButton>
                </div>
              </li>
            ),
          )}
        </ul>
      )}

      {editing === "new" ? (
        <SponsorForm
          tournamentId={tournamentId}
          sponsor={null}
          sortOrder={nextSortOrder(sponsors)}
          onDone={() => {
            setEditing(null);
            void refresh();
          }}
        />
      ) : (
        <button
          type="button"
          onClick={() => setEditing("new")}
          disabled={editing !== null}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-primary/10 px-3 text-xs font-bold text-primary hover:bg-primary/20 disabled:opacity-50 transition"
        >
          <Plus className="w-4 h-4" aria-hidden /> Add a sponsor
        </button>
      )}
    </div>
  );
}

function IconButton({
  label,
  disabled,
  onClick,
  danger,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg transition disabled:opacity-40",
        danger ? "text-danger hover:bg-danger/10" : "text-soft hover:bg-muted",
      )}
    >
      {children}
    </button>
  );
}

function LogoThumb({ sponsor }: { sponsor: Pick<Sponsor, "name" | "logo_url"> }) {
  const src = sponsor.logo_url;
  return (
    <span className="inline-flex h-10 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-on-media">
      {src ? (
        <img src={src} alt="" className="h-8 w-auto max-w-[3.5rem] object-contain" />
      ) : (
        <span className="text-xs font-black text-muted-foreground" aria-hidden>
          {(sponsor.name.trim() || "?").slice(0, 2).toUpperCase()}
        </span>
      )}
    </span>
  );
}

function SponsorForm({
  tournamentId,
  sponsor,
  sortOrder,
  onDone,
}: {
  tournamentId: string;
  sponsor: Sponsor | null;
  sortOrder: number;
  onDone: () => void;
}) {
  const [draft, setDraft] = useState<SponsorDraft>(
    sponsor ? { name: sponsor.name, label: sponsor.label ?? "", website: sponsor.website_url ?? "" } : EMPTY_DRAFT,
  );
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [dropLogo, setDropLogo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const check = checkSponsorDraft(draft);
  const errors = tried ? check.errors : {};

  const pick = (f: File | null) => {
    if (preview) URL.revokeObjectURL(preview);
    setFile(f);
    setPreview(f ? URL.createObjectURL(f) : null);
    if (f) setDropLogo(false);
  };

  const save = async () => {
    setTried(true);
    if (!check.ok) return;
    setSaving(true);
    let uploaded: string | null = null;
    try {
      if (file) uploaded = await uploadSponsorLogo(tournamentId, file);
      const oldPath = sponsor?.logo_path ?? null;
      const logo_path = uploaded ?? (dropLogo ? null : oldPath);
      if (sponsor) {
        await updateSponsor(sponsor.id, { ...check.value, logo_path });
        if (oldPath && oldPath !== logo_path) await removeSponsorLogo(oldPath);
      } else {
        await createSponsor(tournamentId, { ...check.value, sort_order: sortOrder, logo_path });
      }
      if (preview) URL.revokeObjectURL(preview);
      toast.success(sponsor ? "Sponsor saved" : "Sponsor added");
      onDone();
    } catch (e) {
      // Don't leave a logo nobody points at.
      if (uploaded) await removeSponsorLogo(uploaded);
      toast.error(e instanceof Error ? e.message : "Couldn't save the sponsor");
    } finally {
      setSaving(false);
    }
  };

  const shownLogo = dropLogo ? null : preview ?? sponsor?.logo_url ?? null;

  return (
    <div className="space-y-3 rounded-xl border border-border-strong bg-card p-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className={labelCls} htmlFor="sponsor-name">
            Name
          </label>
          <input
            id="sponsor-name"
            className={inputCls}
            value={draft.name}
            maxLength={SPONSOR_LIMITS.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            placeholder="e.g. Acme Sports"
            aria-invalid={!!errors.name}
          />
          {errors.name && <p className="mt-1 text-xs font-bold text-danger">{errors.name}</p>}
        </div>
        <div>
          <label className={labelCls} htmlFor="sponsor-label">
            Label (optional)
          </label>
          <input
            id="sponsor-label"
            className={inputCls}
            value={draft.label}
            maxLength={SPONSOR_LIMITS.label}
            onChange={(e) => setDraft({ ...draft, label: e.target.value })}
            placeholder="e.g. Title sponsor, Shuttle partner"
            aria-invalid={!!errors.label}
          />
          {errors.label && <p className="mt-1 text-xs font-bold text-danger">{errors.label}</p>}
        </div>
        <div className="sm:col-span-2">
          <label className={labelCls} htmlFor="sponsor-website">
            Website (optional)
          </label>
          <input
            id="sponsor-website"
            className={inputCls}
            value={draft.website}
            maxLength={SPONSOR_LIMITS.website}
            inputMode="url"
            onChange={(e) => setDraft({ ...draft, website: e.target.value })}
            placeholder="https://example.com"
            aria-invalid={!!errors.website}
          />
          {errors.website && <p className="mt-1 text-xs font-bold text-danger">{errors.website}</p>}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <LogoThumb sponsor={{ name: draft.name, logo_url: shownLogo }} />
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/heic,image/heif"
          className="hidden"
          onChange={(e) => pick(e.target.files?.[0] ?? null)}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-border-strong px-3 text-xs font-bold text-soft hover:bg-muted"
        >
          <ImagePlus className="w-4 h-4" aria-hidden /> {shownLogo ? "Replace logo" : "Add a logo"}
        </button>
        {shownLogo && (
          <button
            type="button"
            onClick={() => {
              pick(null);
              setDropLogo(true);
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-2 text-xs font-bold text-danger hover:bg-danger/10"
          >
            <X className="w-4 h-4" aria-hidden /> Remove logo
          </button>
        )}
        <span className="text-[11px] text-muted-foreground">PNG with a clear background works best. It is resized for you.</span>
      </div>

      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={() => {
            if (preview) URL.revokeObjectURL(preview);
            onDone();
          }}
          disabled={saving}
          className="min-h-[40px] rounded-xl px-3 text-xs font-bold text-soft hover:bg-muted"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-black text-primary-foreground disabled:opacity-50"
        >
          {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />}
          {sponsor ? "Save" : "Add sponsor"}
        </button>
      </div>
    </div>
  );
}
