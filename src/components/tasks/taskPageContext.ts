import type { TFunction } from "i18next";
import { taskPlatforms } from "@app/platforms";
import type { AgentPageContext } from "../../lib/agentSidebarContext";
import type { Project, RepositoryTask, TaskProvider } from "../../lib/tauri";
import { taskReference } from "../../lib/taskContext";

const viewLabels = {
  connections: "tasks.platformConnections",
  runner: "runners.title",
  schedules: "schedules.title",
  issue: "tasks.issues",
  review: "tasks.title",
} as const;

export function taskPageContext(
  t: TFunction,
  {
    task,
    taskProject,
    provider,
    view,
    projects,
    allProjects,
    visibleItems,
  }: {
    task?: RepositoryTask;
    taskProject?: Project;
    provider: TaskProvider | "all";
    view: keyof typeof viewLabels;
    projects: readonly Project[];
    allProjects: boolean;
    visibleItems?: number;
  },
): AgentPageContext {
  const platform = taskPlatforms.find(
    ({ id }) => id === (task?.provider ?? provider),
  );
  const platformField = {
    label: t("tasks.provider"),
    value: platform?.label ?? t("tasks.allProviders"),
  };
  if (task) {
    return {
      id: `tasks:${task.binding_id}:${task.key}`,
      title: `${taskReference(task)} ${task.title}`,
      workspace: taskProject && {
        projectId: taskProject.id,
        path: taskProject.path,
      },
      fields: [
        platformField,
        {
          label: t("tasks.repository"),
          value: `${task.host}/${task.repository}`,
        },
        {
          label: t("tasks.state"),
          value: t(`tasks.values.${task.state}`, { defaultValue: task.state }),
        },
        { label: t("tasks.assignee"), value: task.assignees.join(", ") },
      ],
    };
  }
  return {
    id: `tasks:${view}`,
    title: view === "review" ? "PR / MR" : t(viewLabels[view]),
    fields: [
      platformField,
      {
        label: t("tasks.project"),
        value: allProjects
          ? t("tasks.allProjects")
          : projects.map(({ name }) => name).join(", "),
      },
      {
        label: t("agentSidebar.visibleItems"),
        value: view === "issue" || view === "review" ? visibleItems : undefined,
      },
    ],
  };
}
