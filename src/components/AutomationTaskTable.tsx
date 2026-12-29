import {
  AutomationAssignmentCells,
  type AssignmentControls,
} from "./AutomationAssignmentCells";
import type { ReactNode } from "react";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronRight, CirclePause, Clock3, GripVertical } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { AutomationTask, Project, ToolInfo } from "../lib/tauri";
import { automationTaskAgent } from "../lib/automationAgents";
import { useDefaultAgentKey } from "../hooks/useDefaultAgentKey";
import {
  automationNextRun,
  automationSchedule,
  automationTime,
  isAutomationPaused,
} from "../lib/automation";
import { ThemedSelect } from "./ThemedSelect";
import { AutomationOriginBadge } from "./AutomationOriginBadge";
import { AutomationStatusBadge } from "./AutomationStatusBadge";
import { AutomationTaskIcon } from "./AutomationTaskIcon";
import { AutomationAgentCell } from "./AutomationAgentCell";
import { cn } from "../utils";
import "./AutomationTaskTable.css";

const unassignedProject = "—";

// Keep column boundaries independent of the filtered rows, including an empty result.
const columns = [
  ["name", "w-[clamp(12rem,22cqw,34rem)]"],
  ["schedule", "w-auto"],
  ["project", "w-[clamp(6.5rem,12cqw,18rem)]"],
  ["host", "w-[clamp(9rem,13cqw,19rem)]"],
  ["agent", "w-[clamp(5.5rem,8cqw,9rem)]"],
  ["nextRun", "w-auto"],
  ["lastRun", "w-auto"],
  ["status", "w-[5.75rem]"],
  ["source", "w-[5.5rem]"],
] as const;

function FilterHeader({
  title,
  label,
  selected,
  onChange,
  children,
}: {
  title: string;
  label: string;
  selected: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <th scope="col" aria-label={title} className="px-2 py-1 font-medium">
      <ThemedSelect
        value={selected}
        onChange={(event) => onChange(event.target.value)}
        aria-label={label}
        renderValue={(value, optionLabel) =>
          value === "all" ? title : optionLabel
        }
        fitContent
        className={cn(
          "h-8 w-fit max-w-full cursor-pointer gap-1 border-0 bg-transparent px-0 align-middle text-xs font-medium hover:bg-transparent hover:text-primary",
          selected === "all" ? "text-muted" : "text-accent",
        )}
      >
        {children}
      </ThemedSelect>
    </th>
  );
}

export function AutomationTaskTable({
  assignment,
  showOrigin,
  host,
  hosts,
  onHost,
  tasks,
  projects,
  project,
  projectOptions,
  hasUnassigned,
  onProject,
  status,
  onStatus,
  tools,
  loading,
  emptyMessage,
  reorderDisabled,
  onOpen,
  onReorder,
  actions,
}: {
  assignment: AssignmentControls;
  showOrigin: boolean;
  host: string;
  hosts: Map<string, string>;
  onHost: (value: string) => void;
  tasks: AutomationTask[];
  projects: Project[];
  project: string;
  projectOptions: { value: string; label: string }[];
  hasUnassigned: boolean;
  onProject: (value: string) => void;
  status: string;
  onStatus: (value: string) => void;
  tools: readonly ToolInfo[];
  loading: boolean;
  emptyMessage: string;
  reorderDisabled: boolean;
  onOpen: (id: string) => void;
  onReorder: (activeId: string, overId: string) => void;
  actions: (task: AutomationTask) => ReactNode;
}) {
  const { t } = useTranslation();
  const defaultAgent = useDefaultAgentKey();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id)
      onReorder(String(active.id), String(over.id));
  };
  return (
    <div
      aria-busy={loading}
      className="overflow-x-auto rounded-xl border border-border-subtle bg-surface [container:automation-table/inline-size]"
    >
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <table className="w-full min-w-[37rem] table-fixed border-collapse text-left text-xs">
          <caption className="sr-only">{t("automation.title")}</caption>
          <colgroup>
            {columns.map(([key, width]) => (
              <col key={key} data-column={key} className={width} />
            ))}
            <col className="w-[8.75rem]" />
          </colgroup>
          <thead className="border-b border-border-subtle bg-bg-secondary text-muted">
            <tr>
              {columns.map(([key]) =>
                key === "project" ? (
                  <FilterHeader
                    key={key}
                    title={t("automation.columns.project")}
                    label={t("automation.projectFilter")}
                    selected={project}
                    onChange={onProject}
                  >
                    <option value="all">{t("automation.allProjects")}</option>
                    {hasUnassigned && (
                      <option
                        value="none"
                        title={t("automation.unassignedProject")}
                      >
                        {unassignedProject}
                      </option>
                    )}
                    {projectOptions.map(({ value, label }) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </FilterHeader>
                ) : key === "host" ? (
                  <FilterHeader
                    key={key}
                    title={t("automation.columns.host")}
                    label={t("automation.hostFilter")}
                    selected={host}
                    onChange={onHost}
                  >
                    <option value="all">{t("automation.allHosts")}</option>
                    {Array.from(hosts, ([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </FilterHeader>
                ) : key === "status" ? (
                  <FilterHeader
                    key={key}
                    title={t("automation.columns.status")}
                    label={t("automation.statusFilter")}
                    selected={status}
                    onChange={onStatus}
                  >
                    <option value="all">{t("automation.allStatuses")}</option>
                    {[
                      "active",
                      "running",
                      "paused",
                      "read_only",
                      "completed",
                      "error",
                      "unknown",
                    ].map((value) => (
                      <option key={value} value={value}>
                        {t(`automation.states.${value}`)}
                      </option>
                    ))}
                  </FilterHeader>
                ) : (
                  <th
                    key={key}
                    data-column={key}
                    scope="col"
                    className="px-2 py-3 font-medium first:pl-8"
                  >
                    {t(`automation.columns.${key}`)}
                  </th>
                ),
              )}
              <th scope="col">
                <span className="sr-only">{t("automation.details")}</span>
              </th>
            </tr>
          </thead>
          <SortableContext
            items={tasks.map((task) => task.id)}
            strategy={verticalListSortingStrategy}
          >
            <tbody className="divide-y divide-border-subtle">
              {tasks.map((task) => (
                <AutomationTaskRow
                  key={task.id}
                  assignment={assignment}
                  showOrigin={showOrigin}
                  task={task}
                  projects={projects}
                  agent={automationTaskAgent(
                    task,
                    tools,
                    defaultAgent,
                    t("herdr.defaultAgent"),
                  )}
                  sortable={tasks.length > 1}
                  reorderDisabled={reorderDisabled}
                  onOpen={onOpen}
                  actions={actions(task)}
                />
              ))}
            </tbody>
          </SortableContext>
        </table>
      </DndContext>
      {!tasks.length && (
        <div className="flex flex-col items-center gap-3 px-5 py-14 text-center text-muted">
          <Clock3 aria-hidden="true" className="h-7 w-7" />
          <p className="text-sm">{t(emptyMessage)}</p>
        </div>
      )}
    </div>
  );
}

function AutomationTaskRow({
  assignment,
  showOrigin,
  task,
  projects,
  agent,
  sortable,
  reorderDisabled,
  onOpen,
  actions,
}: {
  assignment: AssignmentControls;
  showOrigin: boolean;
  task: AutomationTask;
  projects: Project[];
  agent: ReturnType<typeof automationTaskAgent>;
  sortable: boolean;
  reorderDisabled: boolean;
  onOpen: (id: string) => void;
  actions: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: task.id, disabled: !sortable || reorderDisabled });
  const paused = isAutomationPaused(task);
  const description = task.definition?.description;
  const schedule = automationSchedule(task, t);
  return (
    <tr
      ref={setNodeRef}
      tabIndex={0}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
        opacity: isDragging ? 0.5 : undefined,
      }}
      className={cn(
        "group cursor-pointer transition-colors hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
        isDragging && "relative z-10 bg-surface-hover",
      )}
      onClick={(event) => {
        if (!event.currentTarget.contains(event.target as Node)) return;
        if ((event.target as Element).closest("button,a,input,select,textarea"))
          return;
        onOpen(task.id);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        if (!event.currentTarget.contains(event.target as Node)) return;
        if ((event.target as Element).closest("button,a,input,select,textarea"))
          return;
        event.preventDefault();
        onOpen(task.id);
      }}
    >
      <td className="px-2 py-2">
        <div className="flex min-w-0 items-center gap-1">
          {sortable ? (
            <button
              type="button"
              ref={setActivatorNodeRef}
              {...attributes}
              {...listeners}
              data-automation-drag={task.id}
              aria-disabled={reorderDisabled || undefined}
              className="app-button-ghost flex h-7 w-6 shrink-0 cursor-grab items-center justify-center rounded text-muted opacity-0 transition-opacity hover:text-secondary focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-accent group-hover:opacity-100 active:cursor-grabbing aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
              title={t("automation.dragTask", { name: task.name })}
              aria-label={t("automation.dragTask", { name: task.name })}
            >
              <GripVertical aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          ) : (
            <span className="w-6 shrink-0" />
          )}
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => onOpen(task.id)}
              data-automation-id={task.id}
              className="flex w-full min-w-0 items-center gap-2.5 text-left text-sm font-medium text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
              title={task.name}
            >
              <AutomationTaskIcon
                task={task}
                className="automation-task-icon h-7 w-7"
              />
              <span className="min-w-0">
                <span className="block truncate">{task.name}</span>
                {description && (
                  <span
                    className="automation-description mt-0.5 truncate text-xs font-normal text-muted"
                    title={description}
                  >
                    {description}
                  </span>
                )}
                {showOrigin && task.origin !== "external" && (
                  <AutomationOriginBadge origin={task.origin} />
                )}
              </span>
            </button>
            <span
              className="automation-inline-schedule mt-0.5 truncate text-xs font-normal text-muted"
              title={task.schedule}
            >
              {schedule}
            </span>
          </div>
        </div>
      </td>
      <td
        data-column="schedule"
        className="truncate px-2 py-2 text-tertiary"
        title={task.schedule}
      >
        {schedule}
      </td>
      <AutomationAssignmentCells
        task={task}
        controls={assignment}
        projects={projects}
      />
      <td data-column="agent" className="px-2 py-2 text-tertiary">
        <AutomationAgentCell agent={agent} task={task} />
      </td>
      <td data-column="nextRun" className="break-words px-2 py-2 text-tertiary">
        <span
          className={cn(
            paused &&
              "inline-flex items-center gap-1 font-semibold text-primary",
          )}
        >
          {paused && (
            <CirclePause
              aria-hidden="true"
              size={14}
              className="shrink-0 text-warning"
            />
          )}
          {automationNextRun(task, i18n.language, t)}
        </span>
      </td>
      <td data-column="lastRun" className="break-words px-2 py-2 text-tertiary">
        {task.status === "read_only"
          ? "—"
          : automationTime(task.last_run, i18n.language) ||
            t("automation.unknown")}
        {task.status !== "read_only" && task.last_result && (
          <span
            className={cn(
              "mt-1 block truncate text-xs",
              ["ok", "0"].includes(task.last_result)
                ? "text-accent-light"
                : ["skipped", "no_change"].includes(task.last_result)
                  ? "text-muted"
                  : "text-danger",
            )}
            title={task.last_result}
          >
            {["ok", "0"].includes(task.last_result)
              ? t("automation.runSucceeded")
              : task.last_result}
          </span>
        )}
      </td>
      <td className="whitespace-nowrap px-2 py-2">
        <AutomationStatusBadge status={task.status} />
      </td>
      <td data-column="source" className="break-words px-2 py-2 text-tertiary">
        {t(`automation.sources.${task.source}`)}
      </td>
      <td className="pr-3">
        <div className="flex items-center justify-end gap-1">
          {actions}
          <button
            type="button"
            onClick={() => onOpen(task.id)}
            aria-label={t("automation.viewTask", { name: task.name })}
            className="app-button-ghost rounded-md hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-accent p-1.5"
          >
            <ChevronRight aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>
      </td>
    </tr>
  );
}
