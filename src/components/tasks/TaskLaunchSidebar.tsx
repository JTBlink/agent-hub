import { lazy, Suspense, useEffect, useRef } from "react";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type {
  Project,
  RepositoryTask,
  RepositoryTaskDetail,
} from "../../lib/tauri";
import type { ReviewAction } from "../../lib/taskReviewActions";
import { taskDisplayTitle } from "../../lib/taskContext";
import { AgentSidebarModeSwitch } from "../AgentSidebarModeSwitch";

const TaskStartPanel = lazy(() => import("./TaskStartPanel"));

export function TaskLaunchSidebar({
  id,
  task,
  detail,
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
    <aside
      aria-labelledby={`${id}-title`}
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border border-border-subtle bg-bg-secondary max-[900px]:shadow-xl"
    >
      <header className="app-sidebar-header flex shrink-0 items-center gap-2 px-3 py-2">
        <h2
          id={`${id}-title`}
          ref={heading}
          tabIndex={-1}
          title={title}
          className="min-w-0 flex-1 truncate text-sm font-semibold outline-none"
        >
          {title}
        </h2>
        <button
          type="button"
          className="app-button-ghost h-7 w-7 shrink-0 justify-center p-0"
          aria-label={t("common.close")}
          disabled={busy}
          onClick={onClose}
        >
          <X size={15} aria-hidden="true" />
        </button>
      </header>
      <AgentSidebarModeSwitch
        mode="taskLaunch"
        disabled={busy}
        onComposer={onComposer}
      />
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
          action={action}
          projects={projects}
          onBusyChange={onBusyChange}
        />
      </Suspense>
    </aside>
  );
}
