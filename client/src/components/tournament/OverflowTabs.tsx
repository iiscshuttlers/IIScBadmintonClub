import { useRef, type ReactNode } from "react";

export interface OverflowTab {
  id: string;
  label: string;
  icon?: ReactNode;
  /** optional count/badge shown after the label */
  badge?: ReactNode;
}

interface OverflowTabsProps {
  tabs: OverflowTab[];
  activeId: string;
  onChange: (id: string) => void;
  /** active pill classes (defaults to the app primary) */
  activeClassName?: string;
  className?: string;
}

/**
 * Tab strip that never overflows the viewport on mobile: the pills wrap onto
 * extra rows. Replaces raw `flex overflow-x-auto` tab rows that clipped the
 * last tab on narrow screens.
 */
export function OverflowTabs({
  tabs,
  activeId,
  onChange,
  activeClassName = "bg-primary text-primary-foreground shadow-md shadow-primary/20",
  className = "",
}: OverflowTabsProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  // No scrollIntoView on the active tab: the row wraps, so there is nothing to
  // scroll sideways, and scrollIntoView also scrolled the whole page to the
  // strip on mount and on every tab change.

  return (
    <div className={`relative ${className}`}>
      <div
        ref={scrollerRef}
        role="tablist"
        className="flex flex-wrap items-center justify-center gap-2 p-1"
      >
        {tabs.map((tab) => {
          const isActive = tab.id === activeId;
          return (
            <button
              key={tab.id}
              role="tab"
              aria-selected={isActive}
              onClick={() => onChange(tab.id)}
              className={`inline-flex shrink-0 items-center justify-center gap-2 min-h-[44px] whitespace-nowrap rounded-xl px-3.5 py-2.5 text-xs font-black transition-all sm:text-sm ${
                isActive
                  ? activeClassName
                  : "border border-border bg-card text-soft hover:border-border-strong hover:text-foreground"
              }`}
            >
              {tab.icon && <span className="shrink-0">{tab.icon}</span>}
              <span>{tab.label}</span>
              {tab.badge != null && <span className="shrink-0">{tab.badge}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
