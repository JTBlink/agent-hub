import type { ReactNode } from "react";

export function SegmentedTabs<T extends string>({
  id,
  label,
  tabs,
  selected,
  onSelect,
}: {
  id: string;
  label: string;
  tabs: readonly { id: T; label: string; count?: string }[];
  selected: T;
  onSelect: (tab: T) => void;
}) {
  return (
    <div className="app-segmented flex-wrap" role="tablist" aria-label={label}>
      {tabs.map((tab, index) => (
        <button
          type="button"
          role="tab"
          id={`${id}-${tab.id}-tab`}
          key={tab.id}
          tabIndex={selected === tab.id ? 0 : -1}
          aria-selected={selected === tab.id}
          aria-controls={`${id}-${tab.id}-panel`}
          className={`app-segmented-button focus-visible:ring-2 focus-visible:ring-accent ${selected === tab.id ? "app-segmented-button-active" : ""}`}
          onClick={() => onSelect(tab.id)}
          onKeyDown={(event) => {
            const next =
              event.key === "ArrowRight"
                ? (index + 1) % tabs.length
                : event.key === "ArrowLeft"
                  ? (index + tabs.length - 1) % tabs.length
                  : event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? tabs.length - 1
                      : -1;
            if (next < 0) return;
            event.preventDefault();
            const buttons =
              event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
                '[role="tab"]',
              );
            buttons?.[next]?.focus();
            onSelect(tabs[next].id);
          }}
        >
          {tab.label}
          {tab.count && (
            <span className="ml-1.5 rounded bg-background px-1 text-xs tabular-nums text-muted">
              {tab.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

export function SegmentedTabPanel({
  id,
  tab,
  active,
  className = "space-y-3",
  tabIndex,
  children,
}: {
  id: string;
  tab: string;
  active: boolean;
  className?: string;
  tabIndex?: number;
  children?: ReactNode;
}) {
  return (
    <div
      id={`${id}-${tab}-panel`}
      role="tabpanel"
      aria-labelledby={`${id}-${tab}-tab`}
      hidden={!active}
      className={`min-w-0 ${className}`}
      tabIndex={tabIndex}
    >
      {children}
    </div>
  );
}
