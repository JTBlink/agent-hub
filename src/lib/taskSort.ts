import type { RepositoryTask } from "./taskBrowserApi";

export const taskSortFields = ["created", "updated", "comments"] as const;

export interface TaskSort {
  field: (typeof taskSortFields)[number];
  direction: "asc" | "desc";
}

export const defaultTaskSort: TaskSort = {
  field: "updated",
  direction: "desc",
};

export function sortTasks(items: RepositoryTask[], sort: TaskSort) {
  const direction = sort.direction === "asc" ? 1 : -1;
  return items
    .map((task) => ({
      task,
      value:
        sort.field === "comments"
          ? (task.metadata?.comment_count ?? Number.NaN)
          : Date.parse(
              sort.field === "created"
                ? (task.metadata?.created_at ?? "")
                : task.updated_at,
            ),
    }))
    .sort((first, second) => {
      if (first.value === second.value) return 0;
      if (Number.isNaN(first.value)) return Number.isNaN(second.value) ? 0 : 1;
      if (Number.isNaN(second.value)) return -1;
      return direction * (first.value - second.value);
    })
    .map(({ task }) => task);
}
