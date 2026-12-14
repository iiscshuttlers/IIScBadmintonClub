import { History } from 'lucide-react';
import type { TieLineupAuditWithNames } from '@/types/teamTie';
import { formatDateTime } from "@/lib/dates";

/** Lineup, reveal and substitution history for the tie. */
export function TieAuditTrail({ audits }: { audits: TieLineupAuditWithNames[] }) {
  return (
    <div className="p-4 rounded-2xl bg-muted/40 border border-border space-y-3">
      <h4 className="text-xs font-black uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
        <History className="w-4 h-4 text-primary" />
        Lineup, Reveal &amp; Substitution Audit Trail
      </h4>

      <div className="space-y-2">
        {audits.map((a) => (
          <div key={a.id} className="p-2.5 rounded-xl bg-card border border-border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className={`w-2 h-2 rounded-full ${
                a.action_type === 'PLAYER_SUBSTITUTED' 
                  ? 'bg-danger' 
                  : a.action_type === 'ORDER_CHANGED'
                    ? 'bg-info'
                    : 'bg-success'
              }`} />
              <div>
                {a.action_type === 'PLAYER_SUBSTITUTED' ? (
                  <div>
                    <span>
                      <strong className="text-soft">{a.orig_player?.full_name || "Player"}</strong> was replaced by <strong className="text-primary">{a.repl_player?.full_name || "Substitute"}</strong> in Rubber #{a.rubber_order}
                    </span>
                    <div className="text-[10px] text-warning font-bold mt-0.5">
                      ✓ Both captains agreed · Authorized by {a.referee?.full_name || "Official"}
                    </div>
                  </div>
                ) : a.action_type === 'ORDER_CHANGED' ? (
                  <div>
                    <span>Playing order arbitrated and updated</span>
                    <div className="text-[10px] text-info font-bold mt-0.5">
                      Authorized by {a.referee?.full_name || "Official"}
                    </div>
                  </div>
                ) : (
                  <span>Rubber #{a.rubber_order || "All"} revealed by {a.referee?.full_name || "Official"}</span>
                )}
                {a.reason && <div className="text-[10px] text-muted-foreground italic mt-0.5">Reason: {a.reason}</div>}
              </div>
            </div>

            <div className="text-[10px] text-muted-foreground text-right shrink-0">
              <div className="font-mono">{formatDateTime(a.created_at, { year: "never" })}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
