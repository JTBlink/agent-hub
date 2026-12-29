import { useState } from "react";
import { useTranslation } from "react-i18next";
import { hasLocalAutomationHost } from "../lib/automation";
import type { AutomationOverview, AutomationTask, Project } from "../lib/tauri";

export function useAutomationAssignments(
  data: AutomationOverview | null,
  sortedTasks: readonly AutomationTask[],
  projects: Project[],
) {
  const { t } = useTranslation();
  const [host, setHost] = useState("all");
  const localName = data?.local_device_name || t("automation.localHost");
  const hostKey = (task: AutomationTask) =>
    !hasLocalAutomationHost(task)
      ? (task.definition?.execution_device?.id ?? "unassigned")
      : "local";
  const hosts = new Map<string, string>([["local", localName]]);
  for (const device of data?.execution_devices ?? [])
    hosts.set(device.id, device.name + " · " + device.id.slice(0, 6));
  const taskCounts = new Map<string, number>();
  for (const task of sortedTasks) {
    const key = hostKey(task);
    taskCounts.set(key, (taskCounts.get(key) ?? 0) + 1);
    if (hasLocalAutomationHost(task)) continue;
    const device = task.definition?.execution_device;
    hosts.set(
      hostKey(task),
      device
        ? device.name + " · " + device.id.slice(0, 6)
        : t("automation.syncScope.unassigned"),
    );
  }
  const counts = new Map<string, number>();
  for (const project of projects)
    counts.set(project.name, (counts.get(project.name) ?? 0) + 1);
  const projectOptions = projects.map((p) => ({
    path: p.path,
    label: counts.get(p.name) === 1 ? p.name : p.path,
  }));
  const currentHost = hosts.has(host) ? host : "all";
  const matchesHost = (task: AutomationTask) =>
    currentHost === "all" || hostKey(task) === currentHost;
  return {
    localName,
    currentHost,
    hosts,
    taskCounts,
    matchesHost,
    setHost,
    projectOptions,
  };
}
