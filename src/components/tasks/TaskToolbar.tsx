import { useTranslation } from "react-i18next";
import type { ReactNode } from "react";
import type {
  IssueCounts,
  Project,
  RepositoryTask,
  TaskBinding,
  TaskFilters,
} from "../../lib/tauri";
import { TaskQueryToolbar } from "./TaskQueryToolbar";
import { TaskFilterGroup } from "./TaskFilterGroup";
import { TaskSelectedProjects } from "./TaskSelectedProjects";
import type { TaskSortProps } from "./TaskSortMenu";

import {
  TaskScopeToolbar,
  type TaskScopeToolbarProps,
} from "./TaskScopeToolbar";
import { TaskProjectIcon, TaskProjectSelect } from "./TaskProjectSelect";

interface Props extends TaskScopeToolbarProps, TaskSortProps {
  projectIds: string[];
  projects: Project[];
  incompatibleProjectIds: ReadonlySet<string>;
  bindings: TaskBinding[];
  filters: TaskFilters;
  issueCounts?: IssueCounts;
  reviewLabel: string;
  items: RepositoryTask[];
  search: string;
  discovering: boolean;
  loadingMore?: boolean;
  notice?: ReactNode;
  onProjects: (value: string[]) => void;
  onFilters: (patch: Partial<TaskFilters>) => void;
  onSearch: (value: string) => void;
}

export function TaskToolbar({
  provider,
  projectIds,
  projects,
  incompatibleProjectIds,
  bindings,
  filters,
  sort,
  onSort,
  issueCounts,
  reviewLabel,
  items,
  search,
  loading,
  loadingMore,
  notice,
  onProjects,
  onFilters,
  onSearch,
  ...scope
}: Props) {
  const { t } = useTranslation();
  const loadingMessage = loading
    ? t(
        loadingMore
          ? "tasks.loadingMore"
          : items.length
            ? "tasks.refreshingList"
            : "tasks.loadingList",
      )
    : "";
  const repositories = bindings.filter(
    (binding) =>
      (provider === "all" || binding.provider === provider) &&
      projectIds.includes(binding.project_id),
  );
  const selectedProjects = projects.filter((project) =>
    projectIds.includes(project.id),
  );
  return (
    <div className="shrink-0">
      <h1 className="sr-only">{t("tasks.title")}</h1>
      <TaskScopeToolbar
        compact
        {...scope}
        provider={provider}
        loading={loading}
        repository={repositories.length === 1 ? repositories[0] : undefined}
      >
        <TaskFilterGroup
          label={t("tasks.kind")}
          value={filters.kind}
          onChange={(kind) => {
            if (kind !== filters.kind) onFilters({ kind });
          }}
          options={[
            { value: "issue", label: t("tasks.issues") },
            { value: "review", label: reviewLabel },
          ]}
        />
        <div className="w-40 min-w-[5.5rem] shrink">
          <TaskProjectSelect
            compact
            projectIds={projectIds}
            projects={projects}
            incompatibleProjectIds={incompatibleProjectIds}
            bindings={bindings}
            onProjects={onProjects}
          />
        </div>
        {selectedProjects.length > 1 && (
          <div className="min-w-8 flex-1">
            <TaskSelectedProjects
              compact
              projects={selectedProjects}
              projectIcon={(id) => (
                <TaskProjectIcon bindings={bindings} id={id} />
              )}
              tasks={items}
            />
          </div>
        )}
      </TaskScopeToolbar>
      {notice}
      <TaskQueryToolbar
        filters={filters}
        sort={sort}
        onSort={onSort}
        issueCounts={issueCounts}
        items={items}
        search={search}
        loadingMessage={loadingMessage}
        onFilters={onFilters}
        onSearch={onSearch}
      />
    </div>
  );
}
