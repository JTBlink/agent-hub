import { displayHostname, localMachineLabel } from "../lib/machineHostname";
import { AutomationFleet } from "./automationFleet";
import { useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import { remoteDeviceLabels } from "../lib/automationDeviceLabels";
import { hasLocalAutomationHost } from "../lib/automation";
import type { AutomationOverview, AutomationTask, Project } from "../lib/tauri";

export function useAutomationAssignments(
  data: AutomationOverview | null,
  sortedTasks: readonly AutomationTask[],
  projects: Project[],
) {
  const { t } = useTranslation();
  const [host, setHost] = useState("all");
  const { label: localName } = localMachineLabel(
    t("automation.localHost"),
    data?.local_device_name,
  );
  const hostKey = (task: AutomationTask) =>
    !hasLocalAutomationHost(task)
      ? (task.definition?.execution_device?.id ?? "unassigned")
      : "local";
  const devices = new Map(
    (data?.execution_devices ?? []).map((d) => [d.id, d]),
  );
  const taskCounts = new Map<string, number>();
  for (const task of sortedTasks) {
    const key = hostKey(task);
    taskCounts.set(key, (taskCounts.get(key) ?? 0) + 1);
    const device = task.definition?.execution_device;
    if (!hasLocalAutomationHost(task) && device && !devices.has(device.id))
      devices.set(device.id, device);
  }
  const machines = useContext(AutomationFleet);
  const windows = machines.find((machine) => machine.local)?.os === "Windows";
  const pending = new Map<string, string>();
  // A fleet name is presentation only. Only a registered UUID may be assigned.
  const eligible = new Set(data?.execution_devices?.map((device) => device.id));
  for (const machine of machines) {
    if (machine.local) continue;
    const id = machine.automation_device_id;
    const name = machine.hostname?.trim() || machine.name;
    if (id && eligible.has(id)) {
      const device = devices.get(id)!;
      if (machine.hostname?.trim()) devices.set(id, { ...device, name });
      continue;
    }
    const reason =
      machine.os && (machine.os === "Windows") !== windows
        ? "incompatibleShell"
        : machine.connection === "online"
          ? "needsSync"
          : "machineOffline";
    pending.set(
      machine.id,
      displayHostname(name) + " · " + t(`automation.syncScope.${reason}`),
    );
  }
  const hosts = new Map<string, string>([["local", localName]]);
  for (const [id, name] of remoteDeviceLabels([...devices.values()]))
    hosts.set(id, name);
  if (taskCounts.has("unassigned"))
    hosts.set("unassigned", t("automation.syncScope.unassigned"));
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
    pending,
    currentHost,
    hosts,
    taskCounts,
    matchesHost,
    setHost,
    projectOptions,
  };
}
