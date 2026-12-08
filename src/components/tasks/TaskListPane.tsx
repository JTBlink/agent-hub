import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ResizableSidebar } from "../ResizableSidebar";

export function TaskListPane({
  hidden,
  inert,
  children,
}: {
  hidden: boolean;
  inert: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <ResizableSidebar
      storageKey="agent-hub.tasks.list-width"
      label={t("tasks.taskList")}
      minWidth={224}
      reserveWidth={400}
      constrainToParent
      hidden={hidden}
      inert={inert}
      className="task-workspace-list min-w-0 flex-1"
    >
      <div className="min-h-0 min-w-0 flex-1 overflow-auto [color-scheme:var(--color-scheme)] [container:task-list/inline-size]">
        {children}
      </div>
    </ResizableSidebar>
  );
}
