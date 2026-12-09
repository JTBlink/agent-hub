import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useTranslation } from "react-i18next";
import { taskFailure, type RepositoryTask } from "../../lib/taskBrowserApi";
import { CardActionMenu } from "../CardActionMenu";
import { TaskLaunchSidebarButton } from "./TaskLaunchSidebarButton";
import type { TaskAgentRunState } from "../../lib/taskAgentRun";
import { reviewActions, type ReviewAction } from "../../lib/taskReviewActions";

export function TaskRowActions({
  task,
  agentRun,
  canStart,
  onStart,
}: {
  task: RepositoryTask;
  agentRun?: TaskAgentRunState;
  canStart: boolean;
  onStart: (action?: ReviewAction) => void;
}) {
  const { t } = useTranslation();
  const [error, setError] = useState("");
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-end gap-1">
        <TaskLaunchSidebarButton
          task={task}
          agentRun={agentRun}
          disabled={!canStart}
          onClick={() => onStart()}
        />
        <CardActionMenu
          label={t("tasks.moreActions")}
          triggerClassName="h-7 w-6"
          actions={[
            ...reviewActions(task).map((action) => ({
              key: action,
              label: t(`tasks.reviewActions.${action}`),
              disabled: !canStart,
              onSelect: () => onStart(action),
            })),
            {
              key: "browser",
              label: t("tasks.openInBrowser"),
              icon: <ExternalLink size={13} />,
              disabled: !/^https?:\/\//i.test(task.url),
              onSelect: () =>
                void openUrl(task.url).catch((error) =>
                  setError(taskFailure(error).message),
                ),
            },
          ]}
        />
      </div>
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
