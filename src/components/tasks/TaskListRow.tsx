import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import { taskPlatforms } from "@app/platforms";
import type { Project, RepositoryTask } from "../../lib/tauri";
import type { ReviewAction } from "../../lib/taskReviewActions";
import { taskTime } from "../../lib/taskTime";
import { cn } from "../../utils";
import { RepositoryPlatformIcon } from "../RepositoryPlatformIcon";
import { TaskSummaryFacts } from "./TaskFacts";
import { TaskIssueStatus } from "./TaskIssueStatus";
import { TaskRowActions } from "./TaskRowActions";
import { TaskStatusBadge } from "./TaskStatusBadge";

interface TaskRowContextProps {
  task: RepositoryTask;
  project?: Project;
  items: RepositoryTask[];
  onUpdated: (task: RepositoryTask) => void;
  onOpenRepository: (task: RepositoryTask) => void;
}

interface TaskListRowProps extends TaskRowContextProps {
  selected: boolean;
  selectedRow?: Ref<HTMLTableRowElement>;
  onOpen: (task: RepositoryTask, trigger: HTMLElement) => void;
  onStart: (task: RepositoryTask, action?: ReviewAction) => void;
}

export function TaskListRow(props: TaskListRowProps) {
  const { task, project, selected, selectedRow, onOpen, onStart } = props;
  const review = task.kind === "review";
  const reference = `${review && task.provider === "gitlab" ? "!" : "#"}${task.number}`;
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
        const trigger =
          currentTarget.querySelector<HTMLButtonElement>("[data-task-title]");
        if (trigger) onOpen(task, trigger);
      }}
    >
      <td className="px-2 py-2 align-top">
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
        <TaskRowContext {...props} />
      </td>
      <td
        title={task.assignees.join(", ")}
        className="task-list-optional break-words px-2 py-2 align-top leading-6 text-muted"
      >
        {task.assignees.join(", ") || "—"}
      </td>
      <td className="task-list-optional whitespace-nowrap px-2 py-2 align-top tabular-nums leading-6 text-muted">
        {taskTime(task.updated_at)}
      </td>
      <td className="px-1 py-2 align-top">
        <TaskRowActions
          task={task}
          canStart={!!project}
          onStart={(action) => onStart(task, action)}
        />
      </td>
    </tr>
  );
}

function TaskRowContext({
  task,
  project,
  items,
  onOpenRepository,
  onUpdated,
}: TaskRowContextProps) {
  const { t } = useTranslation();
  const state = task.state.toLowerCase();
  const isOpen = state === "open" || state === "opened";
  const stateLabel = isOpen
    ? t(task.metadata?.review?.draft ? "tasks.facts.draft" : "tasks.open")
    : state === "merged" || state === "closed"
      ? t(`tasks.${state}`)
      : task.state;
  const platform = taskPlatforms.find(({ id }) => id === task.provider);
  return (
    <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
      {task.metadata?.author && <span>{task.metadata.author}</span>}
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
          {project?.name ? `${project.name} / ` : ""}
          {task.repository}
        </span>
      </button>
      {task.kind === "issue" ? (
        <TaskIssueStatus task={task} items={items} onUpdated={onUpdated} />
      ) : (
        <TaskStatusBadge state={task.state} label={stateLabel} />
      )}
      <TaskSummaryFacts task={task} />
    </div>
  );
}
