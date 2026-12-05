import {
  Check,
  CircleAlert,
  ListChecks,
  ListTodo,
  PanelTopOpen,
  PanelsTopLeft,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "../../../utils";

export type HerdrSidebarView = "workspaces" | "agents";
const views = ["workspaces", "agents"] as const;

function AgentReminderBadge({
  kind,
  count,
}: {
  kind: "pending" | "completed";
  count: number;
}) {
  const pending = kind === "pending";
  const Icon = pending ? CircleAlert : Check;
  return (
    <span
      aria-hidden="true"
      data-agent-reminder={kind}
      className={cn(
        "inline-flex shrink-0 items-center gap-0.5 rounded-full px-1 text-[10px] font-semibold leading-[14px] tabular-nums text-[var(--color-on-accent)]",
        pending ? "bg-warning" : "bg-accent",
      )}
    >
      <Icon size={10} />
      {count > 99 ? "99+" : count}
    </span>
  );
}

export function HerdrSidebarViewTabs({
  id,
  value,
  pendingCount,
  completedCount = 0,
  onChange,
}: {
  id: string;
  value: HerdrSidebarView;
  pendingCount: number;
  completedCount?: number;
  onChange: (view: HerdrSidebarView) => void;
}) {
  const { t } = useTranslation();
  const reminder = [
    pendingCount ? t("herdr.pendingConfirmation", { count: pendingCount }) : "",
    completedCount
      ? t("herdr.unseenCompletions", { count: completedCount })
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div role="tablist" aria-label="Herdr" className="flex shrink-0 gap-0.5">
      {views.map((view, index) => {
        const label = t(`herdr.${view}`);
        const description = view === "agents" && reminder;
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
              "app-button-ghost inline-flex items-center gap-1 rounded p-1.5 focus-visible:ring-2 focus-visible:ring-accent",
              value === view && "bg-surface-active text-primary",
              description &&
                (pendingCount > 0 ? "text-warning" : "text-accent-light"),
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
            {view === "agents" && (pendingCount > 0 || completedCount > 0) && (
              <span className="inline-flex items-center gap-0.5">
                {pendingCount > 0 && (
                  <AgentReminderBadge kind="pending" count={pendingCount} />
                )}
                {completedCount > 0 && (
                  <AgentReminderBadge kind="completed" count={completedCount} />
                )}
              </span>
            )}
          </button>
        );
      })}
      <span id={`${id}-pending`} role="status" className="sr-only">
        {reminder}
      </span>
    </div>
  );
}
