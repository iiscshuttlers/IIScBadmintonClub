import type { UseMutationResult } from '@tanstack/react-query';
import {
  Loader2,
  ArrowUpDown,
  Check,
  X,
  GripVertical,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { TieFormatRubber } from '@/types/teamTie';
import type { ConsoleTie, RubberComparisonItem } from './types';
import { getPlayingOrderColor } from "./playingOrderColors";

/** Drag-to-reorder editor for the official playing order. */
export function PlayingOrderEditor({
  tie,
  rubbers,
  rubberComparison,
  customPlayingOrders,
  setIsEditingPlayingOrder,
  setPlayingOrderMutation,
  dragOrderList,
  dragOverIdx,
  handleDragStart,
  handleDragOver,
  handleDrop,
  handleDragEnd,
}: {
  tie: ConsoleTie;
  rubbers: TieFormatRubber[];
  rubberComparison: RubberComparisonItem[];
  customPlayingOrders: Record<number, number>;
  setIsEditingPlayingOrder: React.Dispatch<React.SetStateAction<boolean>>;
  setPlayingOrderMutation: UseMutationResult<void, Error, { rubber_order: number; playing_order: number }[], unknown>;
  dragOrderList: number[];
  dragOverIdx: number | null;
  handleDragStart: (idx: number) => void;
  handleDragOver: (e: React.DragEvent, idx: number) => void;
  handleDrop: (idx: number) => void;
  handleDragEnd: () => void;
}) {
  return (
    <div className="p-4 rounded-2xl bg-muted/40 border border-border-strong space-y-4 animate-in fade-in">
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-3">
        <div>
          <h4 className="font-black text-sm text-foreground flex items-center gap-1.5">
            <ArrowUpDown className="w-4 h-4 text-primary" /> Arbitrate Official Playing Order
          </h4>
          <p className="text-xs text-muted-foreground mt-0.5">
            <GripVertical className="w-3.5 h-3.5 inline-block mr-1 text-muted-foreground" />
            Drag the rows to reorder the match sequence. The numbers update automatically.
          </p>
        </div>

        <div className="flex items-center gap-2 self-end sm:self-auto">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setIsEditingPlayingOrder(false)}
            className="rounded-xl font-bold text-xs"
          >
            <X className="w-3.5 h-3.5" /> Cancel
          </Button>
          <Button
            size="sm"
            onClick={() => {
              const payload = Object.entries(customPlayingOrders).map(([rOrder, pOrder]) => ({
                rubber_order: parseInt(rOrder, 10),
                playing_order: pOrder
              }));
              setPlayingOrderMutation.mutate(payload);
            }}
            disabled={setPlayingOrderMutation.isPending}
            className="rounded-xl font-bold text-xs bg-primary text-primary-foreground flex items-center gap-1"
          >
            {setPlayingOrderMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
            Save Official Sequence
          </Button>
        </div>
      </div>

      {/* Drag-to-reorder list */}
      <div className="flex flex-col gap-2">
        {dragOrderList.map((rubberOrder, idx) => {
          const rubber = rubbers.find((r) => r.order === rubberOrder);
          if (!rubber) return null;
          const item = rubberComparison.find((c) => c.rubber.order === rubberOrder);
          const playingPos = idx + 1;
          const isDraggingOver = dragOverIdx === idx;

          return (
            <div
              key={rubberOrder}
              draggable
              onDragStart={() => handleDragStart(idx)}
              onDragOver={(e) => handleDragOver(e, idx)}
              onDrop={() => handleDrop(idx)}
              onDragEnd={handleDragEnd}
              className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 bg-card rounded-xl border transition-all cursor-grab active:cursor-grabbing select-none ${
                isDraggingOver
                  ? 'border-primary/60 ring-2 ring-primary/20 shadow-md bg-primary/5'
                  : 'border-border hover:border-border-strong hover:shadow-sm'
              }`}
            >
              <div className="flex items-center gap-3">
                {/* Drag handle */}
                <div className="text-muted-foreground hover:text-muted-foreground/80 transition-colors shrink-0">
                  <GripVertical className="w-4 h-4" />
                </div>

                {/* Position badge */}
                <span className="font-black text-xs bg-primary/10 text-primary px-2 py-0.5 rounded-full min-w-[2.5rem] text-center">
                  #{playingPos}
                </span>

                <span className="font-black text-xs text-soft">{rubber.label}</span>
                <span className="text-[10px] font-bold text-muted-foreground uppercase px-1.5 py-0.5 rounded bg-muted">{rubber.category}</span>

                {/* Proposed order comparison */}
                <div className="hidden sm:flex items-center gap-1.5 text-xs ml-1">
                  {(() => {
                    const colorA = getPlayingOrderColor(item?.orderA);
                    const colorB = getPlayingOrderColor(item?.orderB);
                    return (
                      <>
                        <span className={`px-2.5 py-0.5 rounded-full font-mono font-black border text-[11px] shadow-2xs ${colorA.bg} ${colorA.text} ${colorA.border}`}>
                          {tie.team_a?.short_name || 'A'}: #{item?.orderA}
                        </span>
                        <span className={`px-2.5 py-0.5 rounded-full font-mono font-black border text-[11px] shadow-2xs ${colorB.bg} ${colorB.text} ${colorB.border}`}>
                          {tie.team_b?.short_name || 'B'}: #{item?.orderB}
                        </span>
                      </>
                    );
                  })()}
                  {item?.isDiscrepant && (
                    <span className="text-[10px] font-black uppercase text-warning bg-warning/25 border border-warning/40 px-2 py-0.5 rounded-full">
                      Differs
                    </span>
                  )}
                </div>
              </div>

              {/* Official order indicator (read-only, driven by position) */}
              <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                <span className="text-[10px] font-bold text-muted-foreground">Official Match:</span>
                <span className="px-2.5 py-1 text-xs font-mono font-black border border-primary/30 rounded-lg bg-primary/5 text-primary">
                  #{playingPos}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <p className="text-[11px] text-muted-foreground text-center">
        Drag rows up or down to reorder · Click <strong>Save Official Sequence</strong> to confirm
      </p>
    </div>
  );
}
