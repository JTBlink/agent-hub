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

export function taskAgentContext(
  t: TFunction,
  task: RepositoryTask,
  project?: Project,
): AgentPageContext {
  return {
    id: `tasks:${task.binding_id}:${task.key}`,
    title: `${taskReference(task)} ${task.title}`,
    workspace: project && { projectId: project.id, path: project.path },
    fields: [
      {
        label: t("tasks.provider"),
        value: taskPlatforms.find(({ id }) => id === task.provider)?.label,
      },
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
  if (task) return taskAgentContext(t, task, taskProject);
  const platform = taskPlatforms.find(({ id }) => id === provider);
  const platformField = {
    label: t("tasks.provider"),
    value: platform?.label ?? t("tasks.allProviders"),
  };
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
