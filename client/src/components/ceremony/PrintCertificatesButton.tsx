import { useState } from "react";
import { toast } from "sonner";
import { Award, Loader2 } from "lucide-react";
import { fetchTournamentMatches } from "@/services/tournamentService";
import { issueCertificate } from "@/lib/certificateRegistry";
import { certificatesFileName, saveCertificatesPdf, type CertificateInput } from "@/lib/certificate";
import { ceremonyPodiums, medalCertificates, type CeremonyMatch } from "@/lib/ceremony";
import { cn } from "@/lib/utils";

export interface CertificateTournament {
  id: string;
  name: string;
  start_date?: string | null;
}

/**
 * Builds the certificate list for every medal winner (each partner of a pair
 * gets their own), registers each one so it carries a verifiable ID, and
 * saves them as one PDF.
 */
export async function printAllCertificates(
  t: CertificateTournament,
  matches: readonly CeremonyMatch[] | null,
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  const rows = matches ?? ((await fetchTournamentMatches(t.id)) as unknown as CeremonyMatch[]);
  const certs = medalCertificates(ceremonyPodiums(rows));
  if (certs.length === 0) return 0;
  const inputs: CertificateInput[] = [];
  for (const c of certs) {
    const base: CertificateInput = { ...c, tournamentName: t.name, date: t.start_date ?? "", tournamentId: t.id };
    try {
      const issued = await issueCertificate(t.id, base);
      inputs.push({ ...base, certificateId: issued.code });
    } catch {
      inputs.push(base); // still printable, just without an ID
    }
  }
  await saveCertificatesPdf(inputs, { fileName: certificatesFileName(t.name), title: `${t.name}: certificates`, onProgress });
  return inputs.length;
}

/** "Print all certificates": one PDF with a certificate for every medal winner. */
export function PrintCertificatesButton({
  tournament,
  matches = null,
  className,
  label = "Print all certificates",
}: {
  tournament: CertificateTournament;
  /** Already loaded matches (tie_id and advances_to_match included); fetched on tap when left out. */
  matches?: readonly CeremonyMatch[] | null;
  className?: string;
  label?: string;
}) {
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const run = async () => {
    setProgress({ done: 0, total: 0 });
    try {
      const n = await printAllCertificates(tournament, matches, (done, total) => setProgress({ done, total }));
      if (n === 0) toast.info("No medals are decided yet. Certificates follow the finals' results.");
      else toast.success(`${n} certificate${n === 1 ? "" : "s"} saved as one PDF`);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "";
      if (!/cancel/i.test(msg)) toast.error("Couldn't make the certificates. Please try again.");
    } finally {
      setProgress(null);
    }
  };

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        void run();
      }}
      disabled={!!progress}
      aria-busy={!!progress}
      className={cn(
        "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-border-strong bg-card px-3 text-sm font-bold text-foreground disabled:opacity-60",
        className,
      )}
    >
      {progress ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Award className="h-4 w-4 text-gold" aria-hidden />}
      {progress ? (progress.total ? `Making ${progress.done} of ${progress.total}…` : "Preparing…") : label}
    </button>
  );
}
