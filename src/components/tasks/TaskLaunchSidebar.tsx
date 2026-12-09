import { lazy, Suspense, useEffect, useRef } from "react";
import { SquarePen, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type {
  Project,
  RepositoryTask,
  RepositoryTaskDetail,
} from "../../lib/tauri";
import type { ReviewAction } from "../../lib/taskReviewActions";
import type { TaskAgentRun } from "../../lib/taskAgentRun";
import { taskDisplayTitle } from "../../lib/taskContext";
import { AgentSidebarPanel } from "../AgentSidebarFrame";

const TaskStartPanel = lazy(() => import("./TaskStartPanel"));

export function TaskLaunchSidebar({
  id,
  task,
  detail,
  agentRun,
  projects,
  action,
  busy,
  visible,
  onClose,
  onComposer,
  onBusyChange,
}: {
  id: string;
  task: RepositoryTask;
  detail: RepositoryTaskDetail | null;
  agentRun?: TaskAgentRun;
  projects: Project[];
  action?: ReviewAction;
  busy: boolean;
  visible: boolean;
  onClose: () => void;
  onComposer: () => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const { t } = useTranslation();
  const title = taskDisplayTitle(task);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (visible) heading.current?.focus();
  }, [visible]);
  return (
    <AgentSidebarPanel
      id={id}
      title={title}
      headingRef={heading}
      actions={
        <>
          <button
            type="button"
            className="app-button-ghost h-7 w-7 shrink-0 justify-center p-0"
            aria-label={t("agentSidebar.composer")}
            title={t("agentSidebar.composer")}
            disabled={busy}
            onClick={onComposer}
          >
            <SquarePen size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="app-button-ghost h-7 w-7 shrink-0 justify-center p-0"
            aria-label={t("common.close")}
            disabled={busy}
            onClick={onClose}
          >
            <X size={15} aria-hidden="true" />
          </button>
        </>
      }
    >
      <Suspense
        fallback={
          <p role="status" className="p-3 text-xs text-muted">
            {t("common.loading")}
          </p>
        }
      >
        <TaskStartPanel
          key={action ?? "start"}
          task={task}
          detail={detail}
          agentRun={agentRun}
          action={action}
          projects={projects}
          onBusyChange={onBusyChange}
        />
      </Suspense>
    </AgentSidebarPanel>
  );
}
