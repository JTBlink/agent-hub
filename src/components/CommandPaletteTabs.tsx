import type { RefObject } from "react";
import { useTranslation } from "react-i18next";

const views = ["search", "history"] as const;
export type PaletteView = (typeof views)[number];

export function CommandPaletteTabs({
  active,
  tabsRef,
  onSelect,
}: {
  active: PaletteView;
  tabsRef: RefObject<HTMLDivElement | null>;
  onSelect: (view: PaletteView) => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      ref={tabsRef}
      role="tablist"
      aria-label={t("titleBar.searchCommands")}
      className="flex shrink-0 gap-3 border-b border-border-subtle px-4"
    >
      {views.map((tab) => (
        <button
          id={`command-palette-tab-${tab}`}
          key={tab}
          type="button"
          role="tab"
          aria-selected={active === tab}
          aria-controls="command-palette-panel"
          tabIndex={active === tab ? 0 : -1}
          className="min-h-9 border-b-2 border-transparent px-2 text-sm text-muted hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent aria-selected:border-accent aria-selected:font-medium aria-selected:text-primary"
          onClick={() => onSelect(tab)}
          onKeyDown={(event) => {
            const alternate = tab === "search" ? "history" : "search";
            const next =
              event.key === "Home"
                ? "search"
                : event.key === "End"
                  ? "history"
                  : event.key === "ArrowLeft" || event.key === "ArrowRight"
                    ? alternate
                    : undefined;
            if (!next) return;
            event.preventDefault();
            onSelect(next);
            tabsRef.current
              ?.querySelector<HTMLButtonElement>(`#command-palette-tab-${next}`)
              ?.focus();
          }}
        >
          {t(`commandPalette.${tab}`)}
        </button>
      ))}
    </div>
  );
}

export function CommandPaletteHints({ shortcut }: { shortcut: string }) {
  const { t } = useTranslation();
  return (
    <div className="flex shrink-0 items-center gap-3 border-t border-border-subtle bg-bg-secondary px-4 py-2 text-xs text-muted">
      <span className="flex items-center gap-1">
        <kbd className="rounded border border-border-subtle bg-surface px-1 font-mono text-xs">
          ↑↓
        </kbd>
        {t("commandPalette.hints.navigate")}
      </span>
      <span className="flex items-center gap-1">
        <kbd className="rounded border border-border-subtle bg-surface px-1 font-mono text-xs">
          ↵
        </kbd>
        {t("commandPalette.hints.open")}
      </span>
      <span className="ml-auto flex items-center gap-1">
        <kbd className="rounded border border-border-subtle bg-surface px-1 font-mono text-xs">
          {shortcut}
        </kbd>
        {t("commandPalette.hints.toggle")}
      </span>
    </div>
  );
}
