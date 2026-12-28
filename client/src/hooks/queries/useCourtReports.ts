import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { fetchCourtReportPhotoUrls, fetchCourtReports } from "@/services/courtReports";

/** Every key here starts with this, so one invalidation refreshes them all. */
export const COURT_REPORTS_KEY = "court-reports";

/** Open court reports (and your own recently closed); admins can ask for closed ones too. */
export function useCourtReports(includeClosed = false) {
  const { session } = useAuth();
  return useQuery({
    queryKey: [COURT_REPORTS_KEY, "list", includeClosed, session?.user?.id ?? null],
    enabled: !!session,
    queryFn: () => fetchCourtReports(includeClosed),
    staleTime: 30_000,
    // The admin list carries reporters' names: not kept in the session cache.
    meta: { persist: false },
    retry: 1,
  });
}

/** Signed links to report photos; they expire, so never kept across reloads. */
export function useCourtReportPhotos(paths: string[]) {
  const { session } = useAuth();
  const key = [...paths].sort().join("|");
  return useQuery({
    queryKey: [COURT_REPORTS_KEY, "photos", key, session?.user?.id ?? null],
    enabled: !!session && paths.length > 0,
    queryFn: () => fetchCourtReportPhotoUrls(paths),
    staleTime: 30 * 60_000,
    meta: { persist: false },
    retry: 1,
  });
}

export function useRefreshCourtReports() {
  const qc = useQueryClient();
  return useCallback(() => qc.invalidateQueries({ queryKey: [COURT_REPORTS_KEY] }), [qc]);
}
