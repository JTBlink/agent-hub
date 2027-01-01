import type { AutomationTask } from "./tauri";

export const groupSetting = "automation_task_groups";
export type TaskGroup = { id: string; name: string };
export type GroupPreferences = {
  groups: TaskGroup[];
  assignment: Record<string, string>;
};

export function readGroups(raw: string | null): GroupPreferences | null {
  if (!raw) return null;
  const value = JSON.parse(raw);
  if (
    !Array.isArray(value?.groups) ||
    !value.groups.every(
      (g: TaskGroup) =>
        typeof g?.id === "string" &&
        g.id &&
        typeof g.name === "string" &&
        g.name.trim(),
    ) ||
    !value.assignment ||
    typeof value.assignment !== "object" ||
    Array.isArray(value.assignment) ||
    !Object.values(value.assignment).every((id) => typeof id === "string")
  )
    throw new Error("Invalid automation task groups");
  return value;
}

export function groupedTasks(
  tasks: AutomationTask[],
  saved: GroupPreferences | null,
) {
  const local = tasks.filter((task) => task.origin === "agent_hub");
  const worker = { id: "worker", name: "AIWorker" };
  const matches = (task: AutomationTask) =>
    /^aiworker(?:$|[\s·:：/._-])/i.test(task.name);
  const groups = saved?.groups ?? (local.some(matches) ? [worker] : []);
  const ids = new Set(groups.map((g) => g.id));
  const rows = local.map((task) => {
    const id =
      saved && Object.hasOwn(saved.assignment, task.id)
        ? saved.assignment[task.id]
        : matches(task)
          ? worker.id
          : "";
    return { ...task, group: ids.has(id) ? id : "" };
  });
  return { groups, rows };
}

export function updateGroups(
  groups: TaskGroup[],
  previous: Record<string, string>,
  group: TaskGroup,
  members: string[],
  visible: string[],
): GroupPreferences {
  const next = groups.filter((g) => g.id !== group.id);
  const index = groups.findIndex((g) => g.id === group.id);
  if (group.name) next.splice(index < 0 ? next.length : index, 0, group);
  const selected = new Set(members);
  const assignment = new Map(Object.entries(previous));
  for (const id of visible) {
    if (group.name && selected.has(id)) assignment.set(id, group.id);
    else if (assignment.get(id) === group.id) assignment.set(id, "");
  }
  return { groups: next, assignment: Object.fromEntries(assignment) };
}
