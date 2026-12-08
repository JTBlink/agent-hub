import type { TFunction } from "i18next";
import type {
  AgentContextSection,
  AgentSidebarRequest,
} from "./agentSidebarContext";
import { automationContextFields } from "./automationContext";
import { automationTime } from "./automation";
import {
  getAutomationHistory,
  getAutomationOutput,
  type AutomationRun,
  type AutomationTask,
} from "./tauri";

const RUN_LIMIT = 5;
const OUTPUT_TAIL_LENGTH = 4_000;

export async function automationFailures(taskId: string) {
  const history = await getAutomationHistory(taskId);
  return history.kind === "executions"
    ? history.runs.filter((run) => run.status === "error").slice(0, RUN_LIMIT)
    : [];
}

export async function automationFailureOutput(taskId: string, runId: string) {
  const output = await getAutomationOutput(taskId, runId);
  if (!output.available) return "";
  const characters = Array.from(output.content.trim());
  return characters.slice(-OUTPUT_TAIL_LENGTH).join("");
}

function automationFailureSection(
  failures: readonly AutomationRun[],
  locale: string,
  t: TFunction,
): AgentContextSection {
  const items = failures.map((run) => {
    const time = run.started_at ?? run.finished_at;
    const fields = [
      time ? automationTime(time, locale) : null,
      run.id,
      run.exit_code !== null
        ? `${t("automation.history.exitCode")} ${run.exit_code}`
        : null,
    ];
    return { id: run.id, text: fields.filter(Boolean).join(" · ") };
  });
  return {
    id: "recent-failures",
    title: t("automation.diagnosis.recentFailures"),
    items,
  };
}

export function automationDiagnosisRequest(
  task: AutomationTask,
  locale: string,
  t: TFunction,
): AgentSidebarRequest {
  const path = task.project || task.definition?.workdir;
  const context = {
    id: "automation-task",
    title: task.name,
    fields: automationContextFields(task, null, t),
  };
  return {
    id: `automation-diagnosis:${task.id}`,
    subject: t("automation.diagnosis.tabLabel", { name: task.name }),
    instruction:
      task.status === "error" ? t("automation.diagnosis.request") : undefined,
    workspace: path ? { path } : undefined,
    sections: [context],
    async loadContext() {
      const failures = await automationFailures(task.id);
      const latest = failures[0];
      return {
        sections: failures.length
          ? [context, automationFailureSection(failures, locale, t)]
          : [context],
        attachment: latest?.has_output
          ? {
              label: t("automation.diagnosis.includeOutput"),
              title: t("automation.diagnosis.outputTail"),
              read: () => automationFailureOutput(task.id, latest.id),
            }
          : undefined,
      };
    },
  };
}
