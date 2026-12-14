import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { fetchMyRotaSlots, type MyRotaState } from "@/services/tournament/rota";

/**
 * The signed-in official's rota slots that haven't ended (any tournament).
 * The query cache is persisted, so the result is a plain object of arrays.
 */
export function useMyRotaSlots() {
  const { session, profile } = useAuth();
  const ids = [...new Set([session?.user?.id, profile?.id].filter((x): x is string => !!x))];
  return useQuery({
    queryKey: ["my_rota_slots", ids.join(",")],
    enabled: ids.length > 0,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
    queryFn: (): Promise<MyRotaState> => fetchMyRotaSlots(ids, new Date().toISOString()),
  });
}

/**
 * The current time, ticking every `everyMs` while `enabled` (for "Now"
 * badges and the running slot). Off, it holds still, so a screen that is
 * busy with something else (a match being scored) isn't re-rendered.
 */
export function useNow(everyMs = 30_000, enabled = true): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!enabled) return;
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), everyMs);
    return () => window.clearInterval(id);
  }, [everyMs, enabled]);
  return now;
}
