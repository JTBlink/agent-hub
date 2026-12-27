import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { HerdrSessionInfo } from "../lib/herdrControlApi";
import { AgentReminderBadge } from "./HerdrSidebarViewTabs";
import type { useSessionCounts } from "../hooks/useSessionCounts";
import { ThemedSelect } from "../../../components/ThemedSelect";

export function HerdrSessionPicker({
  summaries,
  session,
  inventory,
  disabled,
  onChange,
}: {
  summaries: ReturnType<typeof useSessionCounts>;
  session: string;
  inventory: { installed: boolean; sessions: HerdrSessionInfo[] } | null;
  disabled: boolean;
  onChange: (session: string) => void;
}) {
  const reminderId = useId();
  const { t } = useTranslation();
  const items = inventory?.sessions ?? [];
  const label = (item: HerdrSessionInfo) => {
    const source =
      item.backend === "core"
        ? "HC · "
        : item.backend === "tui"
          ? "TUI · "
          : "";
    return `${source}${item.label ?? item.name}${item.running ? "" : ` · ${t("herdr.stopped")}`}`;
  };
  const selected = items.find((item) => item.name === session);
  const { otherPending, counts } = summaries;
  const reminder = [
    otherPending ? t("herdr.sessionsPending", { count: otherPending }) : "",
    [...counts.values()].some((value) => value.stale)
      ? t("herdr.countsStale")
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="min-w-0 max-w-[52%]">
      {reminder && (
        <span id={reminderId} className="sr-only" role="status">
          {reminder}
        </span>
      )}
      <ThemedSelect
        fitContent
        onOpen={summaries.refresh}
        renderValue={(_, text) =>
          otherPending && selected?.running && selected.backend === "core"
            ? (selected.label ?? selected.name)
            : text
        }
        valueBadge={
          otherPending > 0 && (
            <span title={reminder} className="inline-flex shrink-0">
              <AgentReminderBadge kind="pending" count={otherPending} />
            </span>
          )
        }
        optionTrailing={(name) => {
          const value = counts.get(name);
          if (!value)
            return items.find((item) => item.name === name)?.running ? (
              <span className="ml-auto pl-3 text-muted">—</span>
            ) : null;
          if (value.total === 0)
            return value.stale ? (
              <span title={t("herdr.countsStale")}>—</span>
            ) : null;
          const { total } = value;
          const pendingCount = name === session ? 0 : value.pendingCount;
          const completedCount = name === session ? 0 : value.completedCount;
          const description = [
            value.stale ? t("herdr.countsStale") : "",
            t("herdr.agents") + " " + total,
            pendingCount
              ? t("herdr.pendingAttention", { count: pendingCount })
              : "",
            completedCount
              ? t("herdr.unseenCompletions", { count: completedCount })
              : "",
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <span
              className="ml-auto inline-flex shrink-0 items-center justify-end gap-1 pl-3 tabular-nums"
              title={description}
              role="img"
              aria-label={description}
            >
              {pendingCount > 0 && (
                <AgentReminderBadge kind="pending" count={pendingCount} />
              )}
              {completedCount > 0 && (
                <AgentReminderBadge kind="completed" count={completedCount} />
              )}
              <span className="min-w-5 text-right text-xs text-muted">
                {value.stale ? "≈" : ""}
                {total}
              </span>
            </span>
          );
        }}
        singleLineOptions
        className="h-7 w-max max-w-full gap-1 rounded border-transparent bg-transparent px-0.5 py-0 text-xs hover:text-primary"
        aria-label={t("herdr.session")}
        aria-describedby={reminder ? reminderId : undefined}
        title={[selected ? label(selected) : session, reminder]
          .filter(Boolean)
          .join(" · ")}
        value={session}
        disabled={disabled || !inventory?.installed}
        onChange={(event) => onChange(event.target.value)}
      >
        {!selected && <option value={session}>{session}</option>}
        {items.map((item) => (
          <option key={item.name} value={item.name} title={label(item)}>
            {label(item)}
          </option>
        ))}
      </ThemedSelect>
    </div>
  );
}
