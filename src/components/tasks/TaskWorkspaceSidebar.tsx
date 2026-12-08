import { CalendarClock, CircleDot, Server, Settings2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ResizableSidebar } from "../ResizableSidebar";
import type { Project, TaskBinding } from "../../lib/tauri";
import { TaskProjectSelect } from "./TaskProjectSelect";
import { SingleChoiceGroup } from "../SingleChoiceGroup";
import { cn } from "../../utils";

export type TaskWorkspaceView =
  "tasks" | "runner" | "schedules" | "connections";

export function TaskWorkspaceSidebar({
  view,
  projects,
  bindings,
  projectIds,
  onProjects,
  onView,
}: {
  view: TaskWorkspaceView;
  projects: Project[];
  bindings: TaskBinding[];
  projectIds: string[];
  onProjects: (ids: string[]) => void;
  onView: (view: TaskWorkspaceView) => void;
}) {
  const { t } = useTranslation();
  const entries = [
    { key: "tasks", label: t("tasks.taskList"), icon: CircleDot },
    { key: "runner", label: t("runners.title"), icon: Server },
    { key: "schedules", label: t("schedules.title"), icon: CalendarClock },
    {
      key: "connections",
      label: t("tasks.platformConnections"),
      icon: Settings2,
    },
  ] as const;
  return (
    <ResizableSidebar
      storageKey="agent-hub.tasks.sidebar-width"
      label={t("tasks.title")}
      defaultWidth={224}
      minWidth={146}
      maxWidth={360}
      constrainToParent
      className={cn(
        "flex min-h-0 flex-col border-r border-border-subtle pr-3",
        view === "tasks" && "task-workspace-navigation",
      )}
    >
      <header className="app-sidebar-header pb-2">
        <h2 className="text-sm font-medium">{t("tasks.title")}</h2>
      </header>
      <div className="flex min-h-0 flex-col gap-3 overflow-y-auto pt-2">
        {(view === "runner" || view === "schedules") && (
          <TaskProjectSelect
            {...{ projectIds, projects, bindings, onProjects }}
          />
        )}
        <SingleChoiceGroup
          label={t("tasks.title")}
          value={view}
          onChange={onView}
          vertical
          options={entries.map(({ key, label, icon: Icon }) => ({
            value: key,
            label,
            icon: <Icon size={16} aria-hidden="true" />,
          }))}
        />
      </div>
    </ResizableSidebar>
  );
}
