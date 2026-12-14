import { useQuery } from "@tanstack/react-query";
import { useRoute } from "wouter";
import { supabase } from "@/lib/supabase";
import { displayName } from "@/lib/displayName";

/**
 * What a visitor sees of a player before signing in: name, photo and
 * department (public columns only). Champions and draws link to profiles, so
 * a visitor following a name lands on whose profile it is, not just a wall.
 */
export function PlayerPublicHeader() {
  const [, params] = useRoute<{ id: string }>("/player/:id");
  const id = params?.id;
  const { data } = useQuery({
    queryKey: ["player-public-header", id],
    enabled: !!id,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data: row } = await supabase
        .from("players")
        .select("id, full_name, nickname, avatar_url, department")
        .eq("id", id!)
        .maybeSingle();
      return row as { full_name: string | null; nickname: string | null; avatar_url: string | null; department: string | null } | null;
    },
  });
  if (!data?.full_name) return null;
  const initials = data.full_name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");
  return (
    <div className="w-full max-w-md flex items-center gap-4 rounded-3xl border border-border bg-card p-5">
      {data.avatar_url ? (
        <img src={data.avatar_url} alt="" className="w-16 h-16 rounded-full object-cover shrink-0" loading="lazy" />
      ) : (
        <span className="w-16 h-16 rounded-full bg-muted flex items-center justify-center text-xl font-black text-soft shrink-0" aria-hidden>
          {initials}
        </span>
      )}
      <div className="min-w-0">
        <h1 className="text-xl font-black text-foreground truncate">{displayName(data.full_name)}</h1>
        {(data.department || data.nickname) && (
          <p className="text-sm text-muted-foreground truncate">{[data.nickname, data.department].filter(Boolean).join(" · ")}</p>
        )}
      </div>
    </div>
  );
}
