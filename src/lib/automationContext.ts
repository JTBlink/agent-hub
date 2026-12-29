import type { TFunction } from "i18next";
import type {
  AgentContextSection,
  AgentSidebarRequest,
} from "./agentSidebarContext";
import {
  automationLastResult,
  automationSchedule,
  automationTime,
} from "./automation";
import { automationPrompts } from "./automationPrompts";
import {
  getAutomationOutput,
  getAutomationWorkspacePath,
  type AutomationHistory,
  type AutomationOverview,
  type AutomationRun,
  type AutomationTask,
} from "./tauri";

const CONTEXT_ITEM_LIMIT = 5;
const OUTPUT_TAIL_LENGTH = 4_000;

export function automationOverviewRequest(
  options: {
    tasks: readonly AutomationTask[];
    issues: AutomationOverview["issues"];
    error: string | null;
  },
  t: TFunction,
): AgentSidebarRequest {
  const title = t("automation.title");
  const { tasks, issues, error } = options;
  const overview: AgentContextSection = {
    id: "automation-overview",
    title,
    items: [
      {
        id: "visible-count",
        text: t("automation.shownCount", { count: tasks.length }),
      },
      ...tasks.slice(0, CONTEXT_ITEM_LIMIT).map((task) => ({
        id: task.id,
        text: [
          task.name,
          task.id,
          t(`automation.states.${task.status}`),
          ...(task.needs_assignment
            ? [
                t("automation.syncScope.device"),
                t("automation.syncScope.unassigned"),
              ]
            : []),
        ].join(" · "),
      })),
    ],
  };
  const sections = [overview];
  if (error || issues.length) {
    sections.push({
      id: "automation-read-feedback",
      title: t(error ? "automation.loadFailed" : "automation.partialFailure"),
      items: [
        ...(error ? [{ id: "load-error", text: error }] : []),
        ...issues.slice(0, CONTEXT_ITEM_LIMIT).map((issue, index) => ({
          id: `read-issue-${index}`,
          text: `${t(`automation.sources.${issue.source}`)} · ${issue.message}`,
        })),
      ],
    });
  }
  return {
    id: "automation-overview",
    subject: title,
    sections,
    async loadContext() {
      const value = await getAutomationWorkspacePath();
      return {
        sections: [
          {
            ...overview,
            fields: [{ label: t("automation.workspaceDirectory"), value }],
          },
          ...sections.slice(1),
        ],
      };
    },
  };
}

export function automationContextFields(
  task: AutomationTask,
  projectName: string | null,
  t: TFunction,
) {
  const { definition } = task;
  const project = task.project || projectName;
  const scriptDir = definition?.script_dir;
  const location = scriptDir || task.location;
  const workdir = definition?.workdir;
  const prompts =
    task.prompt && definition
      ? automationPrompts(definition, t("automation.defaultPromptVariant"))
      : null;
  const variant =
    prompts && !prompts.invalid && prompts.variants.length > 1
      ? prompts.variants.find(({ id }) => id === prompts.activeId)?.name
      : null;
  const fields = [
    [t("automation.taskId"), task.id],
    [t("automation.columns.project"), project],
    [
      t("automation.workdir"),
      workdir !== project && workdir !== location ? workdir : null,
    ],
    [
      t(scriptDir ? "automation.scriptDir" : "automation.columns.location"),
      location !== project ? location : null,
    ],
    [
      t("automation.syncScope.device"),
      task.needs_assignment ? t("automation.syncScope.unassigned") : null,
    ],
    [t("automation.packageVersion"), definition?.package_options?.version],
    [
      t("automation.columns.status"),
      task.status !== "unknown" ? t(`automation.states.${task.status}`) : null,
    ],
    [
      t("automation.columns.schedule"),
      definition || task.schedule ? automationSchedule(task, t) : null,
    ],
    [t("automation.columns.lastRun"), task.last_run],
    [
      t("automation.columns.lastResult"),
      task.last_result && task.status !== "running"
        ? automationLastResult(task, t)
        : null,
    ],
    [t("automation.activePromptVariant"), variant],
  ];
  return fields.flatMap(([label, value]) =>
    label && value ? [{ label, value }] : [],
  );
}

export async function automationRunOutputTail(taskId: string, runId: string) {
  const output = await getAutomationOutput(taskId, runId);
  if (!output.available) return "";
  return Array.from(output.content.trim()).slice(-OUTPUT_TAIL_LENGTH).join("");
}

export function automationExecutionRequest(
  task: AutomationTask,
  history: AutomationHistory,
  selected: AutomationRun | undefined,
  locale: string,
  t: TFunction,
): AgentSidebarRequest {
  const saved = history.kind === "hermes_outputs";
  const title = t(
    saved ? "automation.history.savedResults" : "automation.history.title",
  );
  const time = (value: string | null) =>
    value ? (saved ? value : automationTime(value, locale)) : null;
  const status = (run: AutomationRun) =>
    t(saved ? "automation.history.saved" : `automation.states.${run.status}`);
  const path = task.project || task.definition?.workdir;
  const sections: AgentContextSection[] = [
    {
      id: "automation-task",
      title: task.name,
      fields: automationContextFields(task, null, t),
    },
  ];
  if (selected) {
    const fields = [
      [t("automation.history.runId"), selected.id],
      [t("automation.columns.status"), status(selected)],
      ...(saved
        ? [
            [
              t("automation.history.savedAt"),
              time(selected.finished_at ?? selected.started_at),
            ],
          ]
        : [
            [t("automation.history.startedAt"), time(selected.started_at)],
            [t("automation.history.finishedAt"), time(selected.finished_at)],
            [t("automation.history.exitCode"), selected.exit_code?.toString()],
            [
              t("automation.history.agentActivity.label"),
              t(
                `automation.history.agentActivity.${selected.agent_activity ?? "unknown"}`,
              ),
            ],
          ]),
    ];
    sections.push({
      id: "automation-execution",
      title,
      fields: fields.flatMap(([label, value]) =>
        label && value ? [{ label, value }] : [],
      ),
    });
  } else {
    sections.push({
      id: "automation-history",
      title,
      items: history.runs.slice(0, CONTEXT_ITEM_LIMIT).map((run) => ({
        id: run.id,
        text: [time(run.started_at ?? run.finished_at), run.id, status(run)]
          .filter(Boolean)
          .join(" · "),
      })),
    });
  }
  return {
    id: `automation-execution:${task.id}:${selected?.id ?? ""}`,
    subject: `${task.name} · ${time(selected?.started_at ?? selected?.finished_at ?? null) ?? title}`,
    workspace: path ? { path } : undefined,
    sections,
    loadContext: selected?.has_output
      ? async () => ({
          sections,
          attachment: {
            label: t("automation.history.includeOutputTail"),
            title: t("automation.history.outputTail"),
            read: () => automationRunOutputTail(task.id, selected.id),
          },
        })
      : undefined,
  };
}

export function automationContext(
  task: AutomationTask,
  projectName: string | null,
  t: TFunction,
): string {
  const lines = [
    `# ${task.name}`,
    "",
    ...automationContextFields(task, projectName, t).map(
      ({ label, value }) => `- ${label}: ${value}`,
    ),
  ];
  // A task package provides the full configuration at the copied script directory.
  if (task.is_package && task.definition?.script_dir) return lines.join("\n");

  const sections = [
    [t("automation.prompt"), task.prompt],
    [
      t("automation.command"),
      task.command !== task.prompt ? task.command : null,
    ],
  ];
  for (const [label, value] of sections) {
    if (value?.trim())
      lines.push(
        "",
        `## ${label}`,
        "",
        value.trimEnd().replace(/^(?=.)/gm, "    "),
      );
  }
  return lines.join("\n");
}
