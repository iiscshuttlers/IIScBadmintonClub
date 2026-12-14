import type { UmpireScoringScreenProps } from "./types";
import {
  Edit2,
  Trash2,
} from "lucide-react";

/** Completed sets with inline score editing, reopen and delete. */
export function SetsHistoryTable({
  match,
  handleEditSet,
  reopenSet,
  deleteSet,
}: Pick<UmpireScoringScreenProps, "match" | "handleEditSet" | "reopenSet" | "deleteSet">) {
  return (
    <div className={`${match.status === "finished" ? "mt-4" : "mt-8"} bg-muted/40 border border-border-strong rounded-2xl overflow-hidden overflow-x-auto`}>
      <table className="w-full text-sm text-left table-fixed">
        <thead className="bg-muted/80 text-[10px] sm:text-xs uppercase text-muted-foreground">
          <tr>
            <th className="px-2 sm:px-4 py-3 border-b border-border-strong font-black w-[40px] sm:w-[60px]"></th>
            <th className="px-2 sm:px-4 py-3 border-b border-border-strong text-center font-black text-primary w-[30%]">
              <div className="flex flex-col items-center justify-center gap-0.5 break-words">
                <span className="line-clamp-2 leading-tight">{match.t1.p1Name}</span>
                {match.t1.p2Name && <span className="line-clamp-2 leading-tight">& {match.t1.p2Name}</span>}
              </div>
            </th>
            <th className="px-2 sm:px-4 py-3 border-b border-border-strong text-center font-black text-info w-[30%]">
              <div className="flex flex-col items-center justify-center gap-0.5 break-words">
                <span className="line-clamp-2 leading-tight">{match.t2.p1Name}</span>
                {match.t2.p2Name && <span className="line-clamp-2 leading-tight">& {match.t2.p2Name}</span>}
              </div>
            </th>
            <th className="px-2 sm:px-4 py-3 border-b border-border-strong font-black text-center text-gold w-[20%]">Winner</th>
            <th className="px-2 sm:px-4 py-3 border-b border-border-strong font-black text-center w-[40px] sm:w-[60px]"></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border-strong/50 text-soft">
          {match.setsHistory.map((setStr, i) => {
            const [s1, s2] = setStr.split("-");
            const n1 = parseInt(s1);
            const n2 = parseInt(s2);
            const t1Won = n1 > n2;
            const t2Won = n2 > n1;
            const winnerStr = t1Won
              ? match.t1.p1Name + (match.t1.p2Name ? ` & ${match.t1.p2Name}` : "")
              : t2Won
                ? match.t2.p1Name + (match.t2.p2Name ? ` & ${match.t2.p2Name}` : "")
                : "-";

            return (
              <tr key={i} className="hover:bg-muted/30 transition-colors">
                <td className="px-2 sm:px-4 py-3 font-bold text-muted-foreground whitespace-nowrap text-xs sm:text-sm">Set {i + 1}</td>
                <td className="px-2 sm:px-4 py-3 text-center">
                  <input
                    type="text"
                    maxLength={2}
                    value={s1}
                    onChange={(e) => {
                      const raw = e.target.value.replace(/[^0-9]/g, "");
                      const capped = raw && parseInt(raw) > match.goldenPoint ? match.goldenPoint.toString() : raw;
                      handleEditSet(i, capped, s2);
                    }}
                    className="w-10 sm:w-16 bg-card border border-border-strong rounded-lg px-1 sm:px-2 py-1 text-center font-bold text-primary outline-none focus:border-primary transition-all [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  />
                </td>
                <td className="px-2 sm:px-4 py-3 text-center">
                  <input
                    type="text"
                    maxLength={2}
                    value={s2}
                    onChange={(e) => {
                      const raw = e.target.value.replace(/[^0-9]/g, "");
                      const capped = raw && parseInt(raw) > match.goldenPoint ? match.goldenPoint.toString() : raw;
                      handleEditSet(i, s1, capped);
                    }}
                    className="w-10 sm:w-16 bg-card border border-border-strong rounded-lg px-1 sm:px-2 py-1 text-center font-bold text-info outline-none focus:border-info transition-all [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  />
                </td>
                <td className="px-2 sm:px-4 py-3 font-semibold text-[10px] sm:text-xs text-muted-foreground text-center">
                  <div className="line-clamp-2 break-words leading-tight">{winnerStr}</div>
                </td>
                <td className="px-2 sm:px-4 py-3 text-center">
                  <div className="flex items-center justify-center gap-1">
                    <button onClick={() => reopenSet(i)} className="p-1.5 sm:p-2 bg-muted hover:bg-muted-strong text-soft hover:text-foreground rounded-lg transition-colors border border-border-strong shadow-xs" title="Reopen Set in Score Panel">
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    {match.setsHistory.length > 1 && (
                      <button onClick={() => deleteSet(i)} className="p-1.5 sm:p-2 bg-muted hover:bg-danger/20 text-muted-foreground hover:text-danger rounded-lg transition-colors border border-border-strong hover:border-danger shadow-xs" title="Delete Set">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
          {!!match.winner && (
            <tr className="bg-primary/20">
              <td colSpan={3} className="px-2 sm:px-4 py-4 font-black text-gold text-right sm:pr-6 uppercase tracking-widest text-[10px] sm:text-xs">
                Match Winner
              </td>
              <td colSpan={2} className="px-2 sm:px-4 py-4 font-black text-gold text-center">
                <div className="line-clamp-2 break-words leading-tight text-[11px] sm:text-sm">
                  {match.winner === 1
                    ? match.t1.p1Name + (match.t1.p2Name ? ` & ${match.t1.p2Name}` : "")
                    : match.winner === 2
                      ? match.t2.p1Name + (match.t2.p2Name ? ` & ${match.t2.p2Name}` : "")
                      : "-"}
                </div>
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
