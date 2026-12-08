import type { TaskFilters, TaskProvider } from "./taskBrowserApi";
import { taskPlatforms } from "@app/platforms";
import { defaultTaskSort, taskSortFields, type TaskSort } from "./taskSort";
export interface TaskViewPreferences {
  provider: "all" | TaskProvider;
  /** Empty selection includes every registered project. */
  projectIds: string[];
  filters: TaskFilters;
  sort: TaskSort;
}
const KEY = "agent-hub.taskView";
export function readTaskViewPreferences(): TaskViewPreferences {
  const defaults: TaskViewPreferences = {
    provider: "all",
    projectIds: [],
    filters: { kind: "issue", state: "open", text: "", personal: "all" },
    sort: defaultTaskSort,
  };
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) || "null");
    if (
      typeof value !== "object" ||
      value === null ||
      !("filters" in value) ||
      typeof value.filters !== "object" ||
      value.filters === null
    )
      return defaults;
    const filter = value.filters;
    const sort = "sort" in value ? value.sort : null;
    return {
      provider:
        "provider" in value &&
        (value.provider === "github" || value.provider === "gitlab") &&
        taskPlatforms.some((platform) => platform.id === value.provider)
          ? value.provider
          : "all",
      projectIds:
        "projectIds" in value && Array.isArray(value.projectIds)
          ? [
              ...new Set(
                value.projectIds.filter(
                  (id): id is string =>
                    typeof id === "string" && id !== "all" && !!id,
                ),
              ),
            ]
          : "projectId" in value &&
              typeof value.projectId === "string" &&
              value.projectId !== "all" &&
              value.projectId
            ? [value.projectId]
            : [],
      filters: {
        kind: "kind" in filter && filter.kind === "review" ? "review" : "issue",
        state:
          "state" in filter &&
          (filter.state === "all" ||
            filter.state === "closed" ||
            filter.state === "merged" ||
            filter.state === "draft")
            ? filter.state
            : "open",
        text:
          "text" in filter && typeof filter.text === "string"
            ? filter.text.slice(0, 256)
            : "",
        personal:
          "personal" in filter &&
          (filter.personal === "created" ||
            filter.personal === "assigned" ||
            filter.personal === "mentioned" ||
            filter.personal === "recent")
            ? filter.personal
            : "all",
        author:
          "author" in filter && typeof filter.author === "string"
            ? filter.author.slice(0, 256)
            : undefined,
        assignee:
          "assignee" in filter && typeof filter.assignee === "string"
            ? filter.assignee.slice(0, 256)
            : undefined,
        labels:
          "labels" in filter && Array.isArray(filter.labels)
            ? filter.labels
                .filter((label): label is string => typeof label === "string")
                .slice(0, 20)
            : undefined,
      },
      sort:
        typeof sort === "object" && sort !== null
          ? {
              field:
                taskSortFields.find(
                  (field) => "field" in sort && sort.field === field,
                ) ?? defaultTaskSort.field,
              direction:
                "direction" in sort && sort.direction === "asc"
                  ? "asc"
                  : "desc",
            }
          : defaultTaskSort,
    };
  } catch {
    return defaults;
  }
}
export function saveTaskViewPreferences(preferences: TaskViewPreferences) {
  try {
    localStorage.setItem(KEY, JSON.stringify(preferences));
  } catch {
    /* View preferences are optional on storage-constrained systems. */
  }
}
