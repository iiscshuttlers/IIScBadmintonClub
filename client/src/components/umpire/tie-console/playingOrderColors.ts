// Consistent distinctive colors for playing order badges (#1, #2, #3, ...)
// Both teams proposing the same number get the same color badge for easy matching!
export const ORDER_COLOR_MAP: Record<number, { bg: string; text: string; border: string }> = {
  1: { bg: 'bg-success/20', text: 'text-success', border: 'border-success/30' },
  2: { bg: 'bg-info/20', text: 'text-info', border: 'border-info/30' },
  3: { bg: 'bg-individual/20', text: 'text-individual', border: 'border-individual/30' },
  4: { bg: 'bg-warning/20', text: 'text-warning', border: 'border-warning/30' },
  5: { bg: 'bg-danger/20', text: 'text-danger', border: 'border-danger/30' },
  6: { bg: 'bg-team/20', text: 'text-team', border: 'border-team/30' },
  7: { bg: 'bg-info/20', text: 'text-info', border: 'border-info/30' },
  8: { bg: 'bg-individual/20', text: 'text-individual', border: 'border-individual/30' },
};

export function getPlayingOrderColor(orderNum?: number | null) {
  if (!orderNum) return { bg: 'bg-muted', text: 'text-muted-foreground', border: 'border-border-strong' };
  return ORDER_COLOR_MAP[orderNum] || {
    bg: 'bg-accent/20',
    text: 'text-accent',
    border: 'border-accent/30'
  };
}
