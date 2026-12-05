import {
  ListChecks,
  ListTodo,
  PanelTopOpen,
  PanelsTopLeft,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "../../../utils";

export type HerdrSidebarView = "workspaces" | "agents";
const views = ["workspaces", "agents"] as const;

export function HerdrSidebarViewTabs({
  id,
  value,
  pendingCount,
  onChange,
}: {
  id: string;
  value: HerdrSidebarView;
  pendingCount: number;
  onChange: (view: HerdrSidebarView) => void;
}) {
  const { t } = useTranslation();
  const pendingLabel = pendingCount
    ? t("herdr.pendingConfirmation", { count: pendingCount })
    : "";
  return (
    <div role="tablist" aria-label="Herdr" className="flex shrink-0 gap-0.5">
      {views.map((view, index) => {
        const label = t(`herdr.${view}`);
        const description = view === "agents" && pendingLabel;
        return (
          <button
            key={view}
            id={`${id}-tab-${view}`}
            role="tab"
            type="button"
            aria-label={label}
            aria-describedby={description ? `${id}-pending` : undefined}
            title={description ? `${label} · ${description}` : label}
            aria-selected={value === view}
            aria-controls={`${id}-panel-${view}`}
            tabIndex={value === view ? 0 : -1}
            className={cn(
              "app-button-ghost relative inline-flex items-center rounded p-1.5 focus-visible:ring-2 focus-visible:ring-accent",
              value === view && "bg-surface-active text-primary",
              description && "text-warning",
            )}
            onClick={() => onChange(view)}
            onKeyDown={(event) => {
              const next =
                event.key === "ArrowRight" || event.key === "ArrowLeft"
                  ? (index + 1) % views.length
                  : event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? views.length - 1
                      : null;
              if (next === null) return;
              event.preventDefault();
              onChange(views[next]);
              const buttons =
                event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
                  '[role="tab"]',
                );
              buttons?.[next]?.focus();
            }}
          >
            {view === "workspaces" ? (
              value === view ? (
                <PanelTopOpen size={17} aria-hidden="true" />
              ) : (
                <PanelsTopLeft size={17} aria-hidden="true" />
              )
            ) : value === view ? (
              <ListChecks size={18} aria-hidden="true" />
            ) : (
              <ListTodo size={18} aria-hidden="true" />
            )}
            {view === "agents" && pendingCount > 0 && (
              <span
                aria-hidden="true"
                className="absolute -right-1 -top-1 min-w-3.5 rounded-full bg-warning px-0.5 text-center text-[10px] font-semibold leading-[14px] text-[var(--color-on-accent)]"
              >
                {pendingCount > 99 ? "99+" : pendingCount}
              </span>
            )}
          </button>
        );
      })}
      <span id={`${id}-pending`} role="status" className="sr-only">
        {pendingLabel}
      </span>
    </div>
  );
}
