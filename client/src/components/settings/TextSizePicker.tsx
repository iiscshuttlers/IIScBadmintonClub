import { TEXT_SIZES, useTextSize } from "@/lib/textSize";
import { cn } from "@/lib/utils";

/** Preview letters, growing with the option they stand for. */
const PREVIEW_CLASS: Record<string, string> = {
  normal: "text-base",
  large: "text-lg",
  xlarge: "text-xl",
};

/**
 * Normal / Large / Extra large (lib/textSize.ts). Remembered on this device;
 * applies at once. `compact` is for the App Preferences dialog.
 */
export function TextSizePicker({ compact = false }: { compact?: boolean }) {
  const [size, setSize] = useTextSize();

  return (
    <div className="space-y-2">
      <div role="radiogroup" aria-label="Text size" className="grid grid-cols-3 gap-2">
        {TEXT_SIZES.map((s) => {
          const active = s.id === size;
          return (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={s.label}
              onClick={() => setSize(s.id)}
              className={cn(
                "min-w-0 flex flex-col items-center justify-center gap-0.5 rounded-xl border-2 bg-background text-foreground px-1.5 transition",
                compact ? "py-1.5" : "py-2.5",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active ? "border-primary" : "border-border hover:border-border-strong",
              )}
            >
              <span aria-hidden className={cn("font-display font-bold leading-none", PREVIEW_CLASS[s.id])}>
                Aa
              </span>
              <span className={cn("text-xs font-bold text-center leading-tight break-words", active ? "text-primary" : "text-soft")}>
                {s.label}
              </span>
            </button>
          );
        })}
      </div>
      {!compact && (
        <p className="text-xs text-muted-foreground">
          Bigger text across the app, on this device. TV, venue and print screens keep their own size.
        </p>
      )}
    </div>
  );
}
