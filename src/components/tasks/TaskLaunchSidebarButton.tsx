import type { MouseEventHandler } from "react";
import { useTranslation } from "react-i18next";
import type { RepositoryTask } from "../../lib/taskBrowserApi";
import type { TaskAgentRunState } from "../../lib/taskAgentRun";
import { cn } from "../../utils";
import { TaskAgentRunIcon } from "./TaskAgentRunIcon";

export function TaskLaunchSidebarButton({
  task,
  agentRun,
  controls,
  disabled,
  showLabel = false,
  onClick,
}: {
  task: Pick<RepositoryTask, "kind" | "provider">;
  agentRun?: TaskAgentRunState;
  controls?: string;
  disabled?: boolean;
  showLabel?: boolean;
  onClick: MouseEventHandler<HTMLButtonElement>;
}) {
  const { t } = useTranslation();
  const label = t(
    task.kind === "issue"
      ? "tasks.launch.handleIssue"
      : task.provider === "gitlab"
        ? "tasks.launch.handleMergeRequest"
        : "tasks.launch.handlePullRequest",
  );
  const stateLabel = agentRun ? t(`tasks.launch.runState.${agentRun}`) : "";
  const accessibleLabel = stateLabel ? `${label} · ${stateLabel}` : label;
  return (
    <button
      type="button"
      className={cn(
        "h-7 shrink-0 whitespace-nowrap focus-visible:ring-2 focus-visible:ring-accent",
        showLabel
          ? "app-button-ghost px-2 text-secondary"
          : "app-button-secondary w-7 p-0",
        agentRun === "working" &&
          "border-accent bg-surface-active text-accent-light",
        agentRun === "blocked" && "border-warning text-warning",
      )}
      aria-label={accessibleLabel}
      aria-controls={controls}
      title={accessibleLabel}
      disabled={disabled}
      onClick={onClick}
    >
      <TaskAgentRunIcon state={agentRun} />
      {showLabel && (stateLabel || label)}
    </button>
  );
}
