import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { fetchEntryAlertState, setEntryAlert } from "@/services/tournament/entryAlerts";

export const ENTRY_ALERT_KEY = "entry-open-alert";

/**
 * The viewer's "tell me when entries open" state (managers: the waiting count
 * too). Signed-out visitors get "not subscribed", which still tells the page
 * the feature is there.
 */
export function useEntryAlert(tournamentId: string | null | undefined, enabled = true) {
  const { session } = useAuth();
  return useQuery({
    queryKey: [ENTRY_ALERT_KEY, tournamentId ?? "", session?.user?.id ?? null],
    enabled: !!tournamentId && enabled,
    queryFn: () => fetchEntryAlertState(tournamentId!),
    staleTime: 60_000,
    retry: 1,
  });
}

export function useSetEntryAlert(tournamentId: string) {
  const qc = useQueryClient();
  const { session } = useAuth();
  return useMutation({
    mutationFn: (on: boolean) => setEntryAlert(tournamentId, on),
    onSuccess: (state) => {
      qc.setQueryData([ENTRY_ALERT_KEY, tournamentId, session?.user?.id ?? null], state);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: [ENTRY_ALERT_KEY, tournamentId] });
    },
  });
}
