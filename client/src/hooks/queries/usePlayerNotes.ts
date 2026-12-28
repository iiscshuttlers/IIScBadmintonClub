import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchMyNotes, saveMyNote, type NotesState, type PlayerNote } from "@/services/playerNotes";

/**
 * My private notes on some players (services/playerNotes). Not persisted to
 * sessionStorage with the rest of the query cache: they're private.
 */
export function useMyNotes(authorId: string | null | undefined, playerIds: string[]) {
  const ids = Array.from(new Set(playerIds.filter((id) => !!id && id !== authorId))).sort();
  return useQuery<NotesState>({
    queryKey: ["private-notes", authorId ?? "", ids.join(",")],
    queryFn: () => fetchMyNotes(authorId!, ids),
    enabled: !!authorId && ids.length > 0,
    staleTime: 60_000,
    retry: 1,
    meta: { persist: false },
  });
}

/** Saves (or, when empty, deletes) my note on a player and refreshes every notes query of mine. */
export function useSaveMyNote(authorId: string | null | undefined) {
  const queryClient = useQueryClient();
  return useMutation<PlayerNote | null, Error, { playerId: string; text: string }>({
    mutationFn: ({ playerId, text }) => {
      if (!authorId) return Promise.reject(new Error("Sign in to keep notes."));
      return saveMyNote(authorId, playerId, text);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["private-notes", authorId ?? ""] });
    },
  });
}
