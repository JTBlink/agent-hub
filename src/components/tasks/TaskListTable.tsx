import { useEffect, useRef, type ReactNode } from "react";
import {
  CircleCheck,
  CircleDot,
  GitMerge,
  GitPullRequest,
  Github,
  Gitlab,
  Inbox,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Project, RepositoryTask } from "../../lib/tauri";
import { cn } from "../../utils";
import { taskTime } from "../../lib/taskTime";
import { TaskSummaryFacts } from "./TaskFacts";
import { TaskStatusBadge } from "./TaskStatusBadge";
import { TaskIssueStatus } from "./TaskIssueStatus";
import { TaskRowActions } from "./TaskRowActions";
import type { ReviewAction } from "../../lib/taskReviewActions";

export function TaskListTable({
  items,
  compact = false,
  loading,
  projects,
  selectedTask,
  empty,
  onOpen,
  onOpenRepository,
  onUpdated,
  onStart,
}: {
  items: RepositoryTask[];
  compact?: boolean;
  loading: boolean;
  projects: Project[];
  selectedTask?: Pick<RepositoryTask, "binding_id" | "key">;
  empty?: ReactNode;
  onOpen: (task: RepositoryTask, trigger: HTMLElement) => void;
  onOpenRepository: (task: RepositoryTask) => void;
  onUpdated: (task: RepositoryTask) => void;
  onStart: (task: RepositoryTask, action?: ReviewAction) => void;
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
    <table
      aria-busy={loading}
      className={cn(
        "w-full table-fixed text-left text-xs",
        compact ? "task-list-compact" : "min-w-[720px]",
      )}
    >
      <thead className="sticky top-0 z-10 bg-bg-secondary text-xs font-medium text-muted">
        <tr>
          <th scope="col" className="task-list-optional w-[100px] px-4 py-2.5">
            ID
          </th>
          <th scope="col" className="px-3 py-2.5">
            {t("tasks.titleContext")}
          </th>
          <th scope="col" className="task-list-optional w-[104px] px-3 py-2.5">
            {t("tasks.assignee")}
          </th>
          <th scope="col" className="task-list-optional w-[104px] px-3 py-2.5">
            {t("tasks.state")}
          </th>
          <th scope="col" className="task-list-optional w-[160px] px-3 py-2.5">
            {t("tasks.updated")}
          </th>
          <th scope="col" className="w-[4.5rem]">
            <span className="sr-only">{t("tasks.moreActions")}</span>
          </th>
        </tr>
      </thead>
      {loading && !items.length && <TaskLoadingRows />}
      <tbody>
        {items.map((task) => {
          const state = task.state.toLowerCase();
          const isOpen = state === "open" || state === "opened";
          const isMerged = state === "merged";
          const Icon = isMerged
            ? GitMerge
            : task.kind === "review"
              ? GitPullRequest
              : isOpen
                ? CircleDot
                : CircleCheck;
          const stateLabel = isOpen
            ? t("tasks.open")
            : isMerged
              ? t("tasks.merged")
              : state === "closed"
                ? t("tasks.closed")
                : task.state;
          const project = projects.find(
            (project) => project.id === task.project_id,
          );
          const selected =
            task.key === selectedKey && task.binding_id === selectedBinding;
          const reference = `${task.kind === "review" && task.provider === "gitlab" ? "!" : "#"}${task.number}`;
          return (
            <tr
              key={`${task.binding_id}/${task.key}`}
              ref={selected ? selectedRow : undefined}
              className={cn(
                "group cursor-pointer border-t border-border-subtle transition-colors hover:bg-surface-hover",
                selected && "bg-surface-active",
              )}
              onClick={(event) => {
                const { target, currentTarget } = event;
                if (
                  !(target instanceof Element) ||
                  !currentTarget.contains(target) ||
                  target.closest("button, a, input, select, textarea")
                )
                  return;
                const trigger =
                  currentTarget.querySelector<HTMLButtonElement>(
                    "[data-task-title]",
                  );
                if (trigger) onOpen(task, trigger);
              }}
            >
              <td className="task-list-optional px-4 py-3 align-top">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle px-2 py-0.5 text-xs tabular-nums text-secondary">
                  <Icon
                    size={12}
                    aria-hidden="true"
                    className={cn(
                      isOpen
                        ? "text-[var(--color-brand-teal)]"
                        : isMerged
                          ? "text-[var(--color-brand-violet)]"
                          : "text-muted",
                    )}
                  />
                  {reference}
                </span>
              </td>
              <td
                className={cn(
                  "min-w-0 border-s-2 px-3 py-3",
                  selected ? "border-accent" : "border-transparent",
                )}
              >
                <button
                  type="button"
                  title={task.title}
                  className="block w-full truncate rounded text-left text-sm font-medium text-secondary outline-none hover:text-accent-light focus-visible:ring-2 focus-visible:ring-accent"
                  data-task-title
                  aria-current={selected ? true : undefined}
                  onClick={(event) => onOpen(task, event.currentTarget)}
                >
                  {task.title}
                </button>
                {compact && (
                  <p
                    className="mt-0.5 truncate text-muted"
                    title={task.repository}
                  >
                    {reference} · {task.repository}
                  </p>
                )}
                <div
                  className={cn(
                    "mt-1.5 flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted",
                    compact && "hidden",
                  )}
                >
                  {task.metadata?.author && <span>{task.metadata.author}</span>}
                  <button
                    type="button"
                    title={`${task.host}/${task.repository}`}
                    aria-label={t("tasks.openRepository", {
                      provider:
                        task.provider === "github" ? "GitHub" : "GitLab",
                      repository: task.repository,
                    })}
                    className="inline-flex min-w-0 items-center gap-1 rounded text-left outline-none hover:text-accent-light focus-visible:ring-2 focus-visible:ring-accent"
                    onClick={() => onOpenRepository(task)}
                  >
                    {task.provider === "github" ? (
                      <Github size={12} className="shrink-0" />
                    ) : (
                      <Gitlab size={12} className="shrink-0" />
                    )}
                    <span className="break-all">
                      {project?.name ? `${project.name} / ` : ""}
                      {task.repository}
                    </span>
                  </button>
                  <TaskSummaryFacts task={task} />
                </div>
              </td>
              <td
                title={task.assignees.join(", ")}
                className="task-list-optional break-words px-3 py-3 align-top leading-6 text-muted"
              >
                {task.assignees.join(", ") || "—"}
              </td>
              <td className="task-list-optional px-3 py-3 align-top leading-6">
                {task.kind === "issue" ? (
                  <TaskIssueStatus
                    task={task}
                    items={items}
                    onUpdated={onUpdated}
                  />
                ) : (
                  <TaskStatusBadge
                    state={task.state}
                    label={
                      isOpen && task.metadata?.review?.draft
                        ? t("tasks.facts.draft")
                        : stateLabel
                    }
                  />
                )}
              </td>
              <td className="task-list-optional whitespace-nowrap px-3 py-3 align-top tabular-nums leading-6 text-muted">
                {taskTime(task.updated_at)}
              </td>
              <td className="px-1 py-3 align-top">
                <TaskRowActions
                  task={task}
                  canStart={!!project}
                  onStart={(action) => onStart(task, action)}
                />
              </td>
            </tr>
          );
        })}
        {!loading && !items.length && empty && (
          <tr>
            <td
              colSpan={compact ? 2 : 6}
              className="px-6 py-16 text-center text-sm text-muted"
            >
              {empty}
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

function TaskLoadingRows() {
  const placeholder = "block h-3 max-w-full rounded bg-surface-active";
  return (
    <tbody aria-hidden="true">
      {["w-3/4", "w-3/5", "w-4/5", "w-2/3", "w-3/4"].map(
        (titleWidth, index) => (
          <tr key={index} className="border-t border-border-subtle">
            <td className="task-list-optional px-4 py-3 align-top">
              <span className={cn(placeholder, "mt-1 h-4 w-12 rounded-full")} />
            </td>
            <td className="px-3 py-3">
              <span className={cn(placeholder, "my-1", titleWidth)} />
              <span className={cn(placeholder, "mt-2.5 w-2/5")} />
            </td>
            <td className="task-list-optional px-3 py-3 align-top">
              <span className={cn(placeholder, "mt-1 w-10")} />
            </td>
            <td className="task-list-optional px-3 py-3 align-top">
              <span className={cn(placeholder, "mt-1 w-12")} />
            </td>
            <td className="task-list-optional px-3 py-3 align-top">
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
