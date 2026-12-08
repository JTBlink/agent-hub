import { Bot } from "lucide-react";
import type { MouseEventHandler } from "react";
import { useTranslation } from "react-i18next";
import type { RepositoryTask } from "../../lib/taskBrowserApi";

export function TaskLaunchSidebarButton({
  task,
  controls,
  disabled,
  showLabel = false,
  onClick,
}: {
  task: Pick<RepositoryTask, "kind" | "provider">;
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
  return (
    <button
      type="button"
      className={`h-7 shrink-0 whitespace-nowrap focus-visible:ring-2 focus-visible:ring-accent ${showLabel ? "app-button-ghost px-2 text-secondary" : "app-button-secondary w-7 p-0"}`}
      aria-label={label}
      aria-controls={controls}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Bot size={16} aria-hidden="true" />
      {showLabel && label}
    </button>
  );
}
