import { useEffect, useRef, type ReactNode } from "react";
import { Inbox } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Project, RepositoryTask, TaskFilters } from "../../lib/tauri";
import { cn } from "../../utils";
import { TaskListRow } from "./TaskListRow";
import { TaskSortMenu, type TaskSortProps } from "./TaskSortMenu";
import type { ReviewAction } from "../../lib/taskReviewActions";
import {
  currentTaskAgentRun,
  type TaskAgentPane,
} from "../../lib/taskAgentRun";
import { taskRunPrefix } from "../../lib/taskPrompt";

export function TaskListTable({
  items,
  agentRuns,
  loading,
  projects,
  selectedTask,
  filters,
  sort,
  onSort,
  onFilters,
  empty,
  onOpen,
  onOpenRepository,
  onUpdated,
  onStart,
}: TaskSortProps & {
  items: RepositoryTask[];
  agentRuns: readonly TaskAgentPane[];
  loading: boolean;
  projects: Project[];
  selectedTask?: Pick<RepositoryTask, "binding_id" | "key">;
  filters: Pick<TaskFilters, "author" | "labels">;
  onFilters: (patch: Partial<TaskFilters>) => void;
  empty?: ReactNode;
  onOpen: (task: RepositoryTask, trigger: HTMLElement) => void;
  onOpenRepository: (task: RepositoryTask) => void;
  onUpdated: (task: RepositoryTask) => void;
  onStart: (
    task: RepositoryTask,
    trigger: HTMLElement,
    action?: ReviewAction,
  ) => void;
}) {
  const { t } = useTranslation();
  const selectedRow = useRef<HTMLTableRowElement>(null);
  const selectedKey = selectedTask?.key;
  const selectedBinding = selectedTask?.binding_id;
  useEffect(() => {
    selectedRow.current?.scrollIntoView?.({
      block: "nearest",
      inline: "nearest",
    });
  }, [selectedBinding, selectedKey]);
  return (
    <>
      <table
        aria-busy={loading}
        className="w-full table-fixed text-left text-xs"
      >
        <thead className="sticky top-0 z-10 bg-bg-secondary text-xs font-medium text-muted">
          <tr>
            <th scope="col" className="task-list-id w-[4.5rem] px-2 py-2">
              ID
            </th>
            <th scope="col" className="px-2 py-2">
              {t("tasks.titleContext")}
            </th>
            <th scope="col" className="task-list-optional w-[7rem] px-2 py-2">
              {t("tasks.assignee")}
            </th>
            <th
              scope="col"
              className="task-list-optional w-36 px-2 py-2"
              aria-sort={
                sort.field === "updated"
                  ? sort.direction === "asc"
                    ? "ascending"
                    : "descending"
                  : undefined
              }
            >
              {t("tasks.updated")}
            </th>
            <th scope="col" className="w-16 px-1">
              <span className="sr-only">{t("tasks.moreActions")}</span>
              <TaskSortMenu sort={sort} onSort={onSort} />
            </th>
          </tr>
        </thead>
        {loading && !items.length && <TaskLoadingRows />}
        <tbody>
          {items.map((task) => {
            const selected =
              task.key === selectedKey && task.binding_id === selectedBinding;
            return (
              <TaskListRow
                key={`${task.binding_id}/${task.key}`}
                task={task}
                agentRun={
                  currentTaskAgentRun(agentRuns, taskRunPrefix(task))?.state
                }
                project={projects.find(({ id }) => id === task.project_id)}
                selected={selected}
                selectedRow={selected ? selectedRow : undefined}
                items={items}
                filters={filters}
                onFilters={onFilters}
                onOpen={onOpen}
                onOpenRepository={onOpenRepository}
                onUpdated={onUpdated}
                onStart={onStart}
              />
            );
          })}
        </tbody>
      </table>
      {!loading && !items.length && empty && (
        <div className="px-6 py-12 text-center text-sm text-muted">{empty}</div>
      )}
    </>
  );
}

function TaskLoadingRows() {
  const placeholder = "block h-3 max-w-full rounded bg-surface-active";
  return (
    <tbody aria-hidden="true">
      {["w-3/4", "w-3/5", "w-4/5", "w-2/3", "w-3/4"].map(
        (titleWidth, index) => (
          <tr key={index} className="border-t border-border-subtle">
            <td className="task-list-id px-2 py-2 align-top">
              <span className={cn(placeholder, "mt-1 h-4 w-12 rounded-full")} />
            </td>
            <td className="px-2 py-2">
              <span className={cn(placeholder, "my-1", titleWidth)} />
              <span className={cn(placeholder, "mt-2.5 w-2/5")} />
            </td>
            <td className="task-list-optional px-2 py-2 align-top">
              <span className={cn(placeholder, "mt-1 w-10")} />
            </td>
            <td className="task-list-optional px-2 py-2 align-top">
              <span className={cn(placeholder, "mt-1 w-24")} />
            </td>
            <td />
          </tr>
        ),
      )}
    </tbody>
  );
}

export function TaskListEmpty({
  connected,
  mismatch,
  onConnect,
}: {
  connected: boolean;
  mismatch: boolean;
  onConnect: () => void;
}) {
  const { t } = useTranslation();
  if (connected) {
    return (
      <div className="flex flex-col items-center gap-3">
        <Inbox
          size={32}
          strokeWidth={1.5}
          aria-hidden="true"
          className="text-muted opacity-60"
        />
        <p>{t("tasks.empty")}</p>
      </div>
    );
  }
  if (mismatch) return null;

  return (
    <div className="mx-auto max-w-md space-y-3">
      <p>{t("tasks.notConnected")}</p>
      <button
        type="button"
        className="app-button-secondary"
        onClick={onConnect}
      >
        {t("tasks.connections")}
      </button>
    </div>
  );
}
