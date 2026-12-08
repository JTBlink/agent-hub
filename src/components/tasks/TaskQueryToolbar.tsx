import { Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { RepositoryTask, TaskFilters } from "../../lib/tauri";
import { ThemedSelect } from "../ThemedSelect";
import { TaskAttributeFilters } from "./TaskAttributeFilters";

const personalOptions = [
  { value: "all", label: "tasks.everyone" },
  { value: "assigned", label: "tasks.assigned" },
  { value: "created", label: "tasks.created" },
] as const;

export function TaskQueryToolbar({
  filters,
  items,
  search,
  loadingMessage,
  onFilters,
  onSearch,
}: {
  filters: TaskFilters;
  items: RepositoryTask[];
  search: string;
  loadingMessage: string;
  onFilters: (patch: Partial<TaskFilters>) => void;
  onSearch: (value: string) => void;
}) {
  const { t } = useTranslation();
  const states: TaskFilters["state"][] = ["open", "closed", "all"];
  if (filters.kind === "review") states.push("merged", "draft");
  const personal =
    filters.assignee === "@me"
      ? "assigned"
      : filters.author === "@me"
        ? "created"
        : "all";
  return (
    <div className="task-toolbar-row flex min-w-0 items-center gap-x-1.5 gap-y-1 pb-1">
      <div className="w-24 min-w-[5rem] shrink">
        <ThemedSelect
          aria-label={t("tasks.state")}
          fitContent
          className="h-7 w-full border-transparent px-2 py-0 text-xs"
          value={filters.state}
          onChange={(event) => {
            const state = states.find((state) => state === event.target.value);
            if (state) onFilters({ state });
          }}
        >
          {states.map((state) => (
            <option key={state} value={state}>
              {t(
                state === "all"
                  ? "tasks.allStates"
                  : state === "draft"
                    ? "tasks.facts.draft"
                    : `tasks.${state}`,
              )}
            </option>
          ))}
        </ThemedSelect>
      </div>
      <div className="w-32 min-w-[5rem] shrink">
        <ThemedSelect
          aria-label={t("tasks.personal")}
          fitContent
          className="h-7 w-full border-transparent px-2 py-0 text-xs"
          value={personal}
          onChange={(event) => {
            const option = personalOptions.find(
              ({ value }) => value === event.target.value,
            );
            if (option) onFilters({ personal: option.value });
          }}
        >
          {personalOptions.map(({ value, label }) => (
            <option key={value} value={value}>
              {t(label)}
            </option>
          ))}
        </ThemedSelect>
      </div>
      <TaskAttributeFilters
        filters={filters}
        items={items}
        onChange={onFilters}
      />
      <TaskSearchField
        search={search}
        onSearch={onSearch}
        onFilters={onFilters}
      />
      <span role="status" className="sr-only">
        {loadingMessage}
      </span>
    </div>
  );
}

function TaskSearchField({
  search,
  onSearch,
  onFilters,
}: {
  search: string;
  onSearch: (value: string) => void;
  onFilters: (patch: Partial<TaskFilters>) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="relative min-w-24 flex-1">
      <Search
        size={14}
        aria-hidden="true"
        className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
      />
      <input
        aria-label={t("tasks.search")}
        className="app-input h-7 w-full pl-8 pr-8 text-xs"
        value={search}
        placeholder={t("tasks.search")}
        maxLength={256}
        onChange={(event) => onSearch(event.target.value)}
      />
      <button
        type="button"
        className="absolute right-1 top-1/2 -translate-y-1/2 app-button-ghost h-6 w-6 p-0"
        aria-label={t("tasks.clearFilters")}
        onClick={() =>
          onFilters({
            state: "open",
            author: "",
            assignee: "",
            labels: [],
            personal: "all",
            text: "",
          })
        }
      >
        <X size={13} />
      </button>
    </div>
  );
}
