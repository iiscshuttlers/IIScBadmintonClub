import { useCallback, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { subscribeToPlayer, unsubscribeFromPlayer } from "@/services/playerService";
import { track } from "@/lib/analytics";
import { offerAlertsAfterFollow } from "@/components/notifications/AlertsNudge";

/** Same lead time as a new follow from the profile's "Notify me" (column default too). */
const DEFAULT_NOTIFY_MINS = 15;

/**
 * Players the signed-in user follows (user_player_subscriptions, keyed by the
 * auth user id, as on the profile), plus a toggle for the directory cards.
 * The query returns an array: the React Query cache is persisted, so no Set.
 */
export function usePlayerFollows(userId: string | undefined, players: Array<{ id: string; full_name?: string | null }>) {
  const qc = useQueryClient();
  const key = ["player-follows", userId ?? null] as const;

  const { data } = useQuery<string[]>({
    queryKey: key,
    enabled: !!userId,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("user_player_subscriptions")
        .select("player_id")
        .eq("user_id", userId!);
      if (error) throw error;
      return (data ?? []).map((r) => r.player_id as string).filter(Boolean);
    },
  });

  const followingIds = useMemo(() => new Set(data ?? []), [data]);

  const handleToggleFollow = useCallback(
    async (playerId: string) => {
      if (!userId) {
        toast.error("Sign in to follow players");
        return;
      }
      const name = players.find((p) => p.id === playerId)?.full_name ?? "this player";
      const wasFollowing = followingIds.has(playerId);
      const before = data ?? [];
      qc.setQueryData<string[]>(key, wasFollowing ? before.filter((id) => id !== playerId) : [...before, playerId]);
      try {
        if (wasFollowing) {
          await unsubscribeFromPlayer(userId, playerId);
          track("player_unsubscribed");
          toast.success(`Stopped following ${name}`);
        } else {
          await subscribeToPlayer(userId, playerId, DEFAULT_NOTIFY_MINS);
          track("player_subscribed", { mins: DEFAULT_NOTIFY_MINS });
          void offerAlertsAfterFollow(`Following ${name}: you'll get an alert before their matches`);
        }
      } catch {
        qc.setQueryData<string[]>(key, before);
        toast.error("Couldn't update the follow. Try again.");
      }
    },
    // key is derived from userId
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userId, players, followingIds, data, qc],
  );

  return { followingIds, handleToggleFollow };
}
