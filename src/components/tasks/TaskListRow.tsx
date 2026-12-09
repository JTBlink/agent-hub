import { useRef, type Ref } from "react";
import { CalendarDays, UserRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import { taskPlatforms } from "@app/platforms";
import type { Project, RepositoryTask, TaskFilters } from "../../lib/tauri";
import type { ReviewAction } from "../../lib/taskReviewActions";
import { taskReference } from "../../lib/taskContext";
import { taskAgeInDays, taskTime } from "../../lib/taskTime";
import { toggleTaskLabel } from "../../lib/taskSearch";
import { cn } from "../../utils";
import { RepositoryPlatformIcon } from "../RepositoryPlatformIcon";
import { Tag } from "../Tag";
import { TaskSummaryFacts } from "./TaskFacts";
import { TaskIssueStatus } from "./TaskIssueStatus";
import { TaskRowActions } from "./TaskRowActions";
import type { TaskAgentRunState } from "../../lib/taskAgentRun";
import { TaskStatusBadge } from "./TaskStatusBadge";

interface TaskRowContextProps {
  task: RepositoryTask;
  project?: Project;
  items: RepositoryTask[];
  filters: Pick<TaskFilters, "author" | "labels">;
  onFilters: (patch: Partial<TaskFilters>) => void;
  onUpdated: (task: RepositoryTask) => void;
  onOpenRepository: (task: RepositoryTask) => void;
}

interface TaskListRowProps extends TaskRowContextProps {
  agentRun?: TaskAgentRunState;
  selected: boolean;
  selectedRow?: Ref<HTMLTableRowElement>;
  onOpen: (task: RepositoryTask, trigger: HTMLElement) => void;
  onStart: (
    task: RepositoryTask,
    trigger: HTMLElement,
    action?: ReviewAction,
  ) => void;
}

export function TaskListRow(props: TaskListRowProps) {
  const { t } = useTranslation();
  const {
    task,
    agentRun,
    project,
    selected,
    selectedRow,
    filters,
    onFilters,
    onOpen,
    onStart,
  } = props;
  const title = useRef<HTMLButtonElement>(null);
  const reference = taskReference(task);
  return (
    <tr
      ref={selectedRow}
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
        if (title.current) onOpen(task, title.current);
      }}
    >
      <td className="task-list-id px-2 py-2 align-top">
        <span
          className="block truncate tabular-nums text-muted"
          title={reference}
        >
          {reference}
        </span>
      </td>
      <td
        className={cn(
          "min-w-0 border-s-2 px-2 py-2",
          selected ? "border-accent" : "border-transparent",
        )}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <button
            ref={title}
            type="button"
            title={task.title}
            className="max-w-full truncate rounded text-left text-sm font-medium text-primary outline-none hover:text-accent-light focus-visible:ring-2 focus-visible:ring-accent"
            data-task-title
            aria-current={selected ? true : undefined}
            onClick={(event) => onOpen(task, event.currentTarget)}
          >
            {task.title}
          </button>
          {task.metadata?.labels.map((label) => (
            <Tag
              key={label}
              selected={filters.labels?.includes(label) ?? false}
              aria-label={t("tasks.filterByLabel", { label })}
              title={t("tasks.filterByLabel", { label })}
              className="min-w-0 py-0"
              onClick={() =>
                onFilters({
                  labels: toggleTaskLabel(filters.labels ?? [], label),
                })
              }
            >
              <span className="truncate">{label}</span>
            </Tag>
          ))}
        </div>
        <TaskRowContext {...props} reference={reference} />
      </td>
      <td
        title={task.assignees.join(", ")}
        className="task-list-optional break-words px-2 py-2 align-top leading-6 text-muted"
      >
        {task.assignees.join(", ") || "—"}
      </td>
      <td className="task-list-optional whitespace-nowrap px-2 py-2 align-top tabular-nums leading-6 text-muted">
        <time dateTime={task.updated_at}>{taskTime(task.updated_at)}</time>
      </td>
      <td className="px-1 py-2 align-top">
        <TaskRowActions
          agentRun={agentRun}
          task={task}
          canStart={!!project}
          onStart={(action) => {
            if (title.current) onStart(task, title.current, action);
          }}
        />
      </td>
    </tr>
  );
}

function TaskRowContext({
  task,
  project,
  items,
  filters,
  onFilters,
  onOpenRepository,
  onUpdated,
  reference,
}: TaskRowContextProps & { reference: string }) {
  const { t } = useTranslation();
  const state = task.state.toLowerCase();
  const isOpen = state === "open" || state === "opened";
  const stateLabel = isOpen
    ? t(task.metadata?.review?.draft ? "tasks.facts.draft" : "tasks.open")
    : state === "merged" || state === "closed"
      ? t(`tasks.${state}`)
      : task.state;
  const platform = taskPlatforms.find(({ id }) => id === task.provider);
  const author = task.metadata?.author;
  const created = task.metadata?.created_at;
  const ageInDays = taskAgeInDays(created);
  const assignees = task.assignees.join(", ");
  return (
    <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted">
      <span className="task-list-compact shrink-0 tabular-nums">
        {reference}
      </span>
      <button
        type="button"
        title={`${task.host}/${task.repository}`}
        aria-label={t("tasks.openRepository", {
          provider: platform?.label ?? task.provider,
          repository: task.repository,
        })}
        className="inline-flex min-w-0 max-w-full items-center gap-1 rounded text-left outline-none hover:text-accent-light focus-visible:ring-2 focus-visible:ring-accent"
        onClick={() => onOpenRepository(task)}
      >
        <RepositoryPlatformIcon
          providers={[task.provider]}
          fallbackLabel={t("tasks.project")}
        />
        <span className="truncate">
          {project?.name && !task.repository.endsWith(`/${project.name}`)
            ? `${project.name} / `
            : ""}
          {task.repository}
        </span>
      </button>
      {task.kind === "issue" ? (
        <TaskIssueStatus task={task} items={items} onUpdated={onUpdated} />
      ) : (
        <TaskStatusBadge state={task.state} label={stateLabel} />
      )}
      {author && (
        <button
          type="button"
          aria-pressed={filters.author === author}
          title={t("tasks.filterByAuthor", { author })}
          aria-label={t("tasks.filterByAuthor", { author })}
          className="max-w-full truncate rounded text-left hover:text-accent-light hover:underline focus-visible:outline focus-visible:outline-accent aria-pressed:text-accent-light"
          onClick={() =>
            onFilters({ author: filters.author === author ? "" : author })
          }
        >
          {author}
        </button>
      )}
      {created && ageInDays !== null && (
        <time
          dateTime={created}
          title={`${t("tasks.createdAgeLabel")} · ${taskTime(created, false)}`}
          className="inline-flex items-center gap-1 whitespace-nowrap tabular-nums"
        >
          <CalendarDays size={13} aria-hidden="true" />
          <span className="sr-only">{t("tasks.createdAgeLabel")} </span>
          {t("tasks.createdAge", { count: ageInDays })}
        </time>
      )}
      {assignees && (
        <span
          title={`${t("tasks.assignee")} · ${assignees}`}
          className="task-list-compact min-w-0 items-center gap-1"
        >
          <UserRound size={13} className="shrink-0" aria-hidden="true" />
          <span className="sr-only">{t("tasks.assignee")} </span>
          <span className="truncate">{assignees}</span>
        </span>
      )}
      <TaskSummaryFacts task={task} />
    </div>
  );
}
