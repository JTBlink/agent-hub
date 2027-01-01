import type { TFunction } from "i18next";
import type {
  AutomationTask,
  AutomationDraft,
  AutomationSchedule,
  Project,
} from "./tauri";

export function automationPromptFile(draft: AutomationDraft) {
  return (
    draft.files?.find((file) => file.path === "prompts/prompt.md") ??
    draft.files?.find(
      (file) => file.path === "prompt.md" || file.path.endsWith("/prompt.md"),
    )
  );
}

export type AutomationAgentConfig = {
  runner: { kind: string; session: string; title: string };
  launch: { arguments: string[]; scheme_id?: string };
  execution: {
    backend?: "native" | "hc";
    wait_timeout_seconds: number;
    include_task_variables?: boolean;
    session_reuse_seconds?: number;
  };
};

export function automationAgentConfig(draft: AutomationDraft) {
  const file = draft.files?.find(
    (file) =>
      file.path === "config/agent.json" ||
      file.path.endsWith("/config/agent.json"),
  );
  if (!file) return null;
  try {
    const value: unknown = JSON.parse(file.content);
    if (
      !value ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      !("runner" in value) ||
      !("launch" in value) ||
      !("execution" in value)
    )
      return null;
    const candidate = value as Record<string, unknown>;
    const runner = candidate.runner;
    const launch = candidate.launch;
    const execution = candidate.execution;
    if (
      !runner ||
      typeof runner !== "object" ||
      Array.isArray(runner) ||
      !launch ||
      typeof launch !== "object" ||
      Array.isArray(launch) ||
      !execution ||
      typeof execution !== "object" ||
      Array.isArray(execution)
    )
      return null;
    const runnerValue = runner as Record<string, unknown>;
    const launchValue = launch as Record<string, unknown>;
    const executionValue = execution as Record<string, unknown>;
    if (
      typeof runnerValue.kind !== "string" ||
      typeof runnerValue.session !== "string" ||
      !runnerValue.session ||
      typeof runnerValue.title !== "string" ||
      !runnerValue.title.trim() ||
      (launchValue.scheme_id !== undefined &&
        (typeof launchValue.scheme_id !== "string" ||
          !/^[a-zA-Z0-9_-]{1,128}$/.test(launchValue.scheme_id))) ||
      !Array.isArray(launchValue.arguments) ||
      launchValue.arguments.length > 128 ||
      !launchValue.arguments.every(
        (arg) =>
          typeof arg === "string" &&
          arg.length <= 4096 &&
          !/[\0\r\n]/.test(arg),
      ) ||
      (executionValue.backend !== undefined &&
        executionValue.backend !== "native" &&
        executionValue.backend !== "hc") ||
      typeof executionValue.wait_timeout_seconds !== "number" ||
      !Number.isInteger(executionValue.wait_timeout_seconds) ||
      executionValue.wait_timeout_seconds < 60 ||
      executionValue.wait_timeout_seconds > 7200 ||
      (executionValue.include_task_variables !== undefined &&
        typeof executionValue.include_task_variables !== "boolean") ||
      (executionValue.session_reuse_seconds !== undefined &&
        (typeof executionValue.session_reuse_seconds !== "number" ||
          !Number.isInteger(executionValue.session_reuse_seconds) ||
          executionValue.session_reuse_seconds < 0 ||
          executionValue.session_reuse_seconds > 86400))
    )
      return null;
    return {
      file,
      value: value as AutomationAgentConfig,
      agent: runnerValue.kind,
    };
  } catch {
    return null;
  }
}

function normalizeProjectPath(path: string) {
  return path.replace(/\\/g, "/").replace(/\/+$/, "") || "/";
}

/** Prefer the registered workspace name; unregistered directories use their final segment. */
export function automationProjectName(
  path: string | null,
  projects: Project[],
) {
  if (!path) return null;
  const normalized = normalizeProjectPath(path);
  return (
    projects.find(
      (project) => normalizeProjectPath(project.path) === normalized,
    )?.name ||
    normalized.split("/").pop() ||
    path
  );
}

export function automationProjectKey(path: string | null) {
  return path ? "path:" + normalizeProjectPath(path) : "none";
}

export function automationProjectOptions(
  tasks: AutomationTask[],
  projects: Project[],
  activeProjectPath?: string,
) {
  const paths = new Set<string>();
  if (activeProjectPath) paths.add(normalizeProjectPath(activeProjectPath));
  let hasUnassigned = false;
  for (const { project } of tasks) {
    if (project) paths.add(normalizeProjectPath(project));
    else hasUnassigned = true;
  }
  const names = new Map<string, number>();
  const options = Array.from(paths, (path) => {
    const name = automationProjectName(path, projects) ?? path;
    names.set(name, (names.get(name) ?? 0) + 1);
    return { value: automationProjectKey(path), name, path };
  })
    .map(({ value, name, path }) => ({
      value,
      label: names.get(name) === 1 ? name : `${name} (${path})`,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
  return { hasUnassigned, options };
}

export type AutomationSourceFilter = "all" | "system" | "hermes";

export const HIDE_PAUSED = "unpaused";

export function matchesAutomationStatus(status: string, filter: string) {
  return (
    filter === "all" ||
    (filter === HIDE_PAUSED ? status !== "paused" : status === filter)
  );
}

export function filterAutomationTasks(
  tasks: AutomationTask[],
  query: string,
  source: AutomationSourceFilter,
  status: string,
  projects: Project[] = [],
  hosts?: ReadonlyMap<string, string>,
) {
  const search = query.trim().toLocaleLowerCase();
  return tasks.filter(
    (task) =>
      (source === "all" ||
        (source === "hermes") === (task.source === "hermes")) &&
      matchesAutomationStatus(task.status, status) &&
      [
        task.name,
        hosts?.get(
          hasLocalAutomationHost(task)
            ? "local"
            : (task.definition?.execution_device?.id ?? "unassigned"),
        ),
        task.definition?.execution_device?.name,
        task.definition?.description,
        task.identifier,
        task.bundle_id,
        task.schedule,
        task.project,
        task.pending_project,
        automationProjectName(task.project, projects),
        task.command,
        task.prompt,
        task.source,
        task.location,
      ].some((value) => value?.toLocaleLowerCase().includes(search)),
  );
}

/** Preserve provider text when it is not an ISO timestamp; never invent a date. */
export function automationTime(value: string | null, locale: string) {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? value : new Date(time).toLocaleString(locale);
}

export function automationLastResult(
  task: AutomationTask | undefined,
  t: TFunction,
) {
  if (task?.status === "running") return t("automation.states.running");
  if (task?.last_result === "ok" || task?.last_result === "0")
    return t("automation.runSucceeded");
  return task?.last_result || t("automation.unknown");
}

export function hasLocalAutomationHost(task: AutomationTask): boolean {
  return !task.needs_assignment && task.status !== "read_only";
}

export function automationHostKey(task: AutomationTask): string {
  return hasLocalAutomationHost(task)
    ? "local"
    : (task.definition?.execution_device?.id ?? "unassigned");
}

export function isAutomationPaused(task: AutomationTask | undefined): boolean {
  if (task?.status === "read_only") return false;
  return task?.status === "paused" || task?.definition?.enabled === false;
}

/** launchd interval jobs expose a cadence, not an authoritative next timestamp. */
export function automationNextRun(
  task: AutomationTask | undefined,
  locale: string,
  t: TFunction,
): string {
  if (task?.status === "read_only") return "—";
  if (isAutomationPaused(task)) return t("automation.states.paused");
  if (task?.definition?.schedule.kind === "manual")
    return t("automation.schedules.manual");
  const timestamp = automationTime(task?.next_run ?? null, locale);
  if (timestamp) return timestamp;
  if (
    task?.source === "launchd" &&
    ["active", "running", "error"].includes(task.status) &&
    (!task.is_package || task.can_run) &&
    task.definition?.schedule.kind === "interval" &&
    task.definition.schedule.minutes > 0
  )
    return t("automation.systemScheduledInterval", {
      schedule: automationSchedule(task, t),
    });
  return t("automation.unknown");
}

/** Presentation uses the saved schedule; raw provider text remains searchable. */
export function automationSchedule(task: AutomationTask, t: TFunction): string {
  const schedule = task.definition?.schedule;
  return schedule
    ? formatAutomationSchedule(schedule, t)
    : task.schedule || t("automation.unknown");
}

export const MAX_DAILY_TIMES = 48;
export function formatLocalTime({
  hour,
  minute,
}: {
  hour: number;
  minute: number;
}) {
  return [hour, minute].map((n) => String(n).padStart(2, "0")).join(":");
}

export function formatAutomationSchedule(
  schedule: AutomationSchedule,
  t: TFunction,
): string {
  if (schedule.kind === "manual") return t("automation.schedules.manual");
  if (schedule.kind === "custom") return schedule.expression;
  if (schedule.kind === "interval")
    return t("automation.everyMinutes", { count: schedule.minutes });
  if (schedule.kind === "hourly")
    return t("automation.hourlyAt", {
      minute: String(schedule.minute).padStart(2, "0"),
    });
  const times = schedule.kind === "daily" ? [schedule] : schedule.times;
  return `${t(schedule.weekdays ? "automation.schedules.weekdays" : "automation.schedules.daily")} ${times.map(formatLocalTime).sort().join(t("automation.timeSeparator"))}`;
}
