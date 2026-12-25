import type { TFunction } from "i18next";
import type { FleetAlert, FleetMachine, FleetSnapshot } from "./api";
import type { MetricKey } from "./timeline";

function freshDiskFreeBytes(machine: FleetMachine) {
  if (machine.connection !== "online" || machine.sampling !== "fresh")
    return null;
  const total = machine.sample?.disk_total_bytes;
  const used = machine.sample?.disk_used_bytes;
  return total != null &&
    used != null &&
    total > 0 &&
    used >= 0 &&
    used <= total
    ? total - used
    : null;
}

export function metricLabels(t: TFunction) {
  const metrics: Record<MetricKey, string> = {
    cpu_percent: "CPU",
    memory_percent: t("fleetMonitor.memory", "Memory"),
    disk_percent: t("fleetMonitor.disk", "Disk"),
  };
  return metrics;
}

export function fleetMachineIndex(
  snapshot: FleetSnapshot | undefined,
  t: TFunction,
) {
  const alertLabels: Record<FleetAlert["kind"], string> = {
    cpu: t("fleetMonitor.alertCpu", "High CPU usage"),
    memory: t("fleetMonitor.alertMemory", "High memory usage"),
    disk: t("fleetMonitor.alertDisk", "System disk alert"),
    sampling: t("fleetMonitor.alertSampling", "Sampling interrupted"),
    offline: t("fleetMonitor.alertOffline", "Machine offline"),
  };
  const machines = snapshot?.machines ?? [];
  const alarms = snapshot?.alerts ?? [];
  const machinesById = new Map(
    machines.map((machine) => [machine.id, machine]),
  );
  const activeAlarms = new Map<string, string[]>();
  for (const alert of alarms) {
    const machine = machinesById.get(alert.machine_id);
    if (
      !machine ||
      alert.resolved_at !== null ||
      (alert.kind === "disk" && freshDiskFreeBytes(machine) !== null) ||
      alert.session !== (machine.local ? null : snapshot?.session)
    )
      continue;
    const reasons = activeAlarms.get(machine.id) ?? [];
    reasons.push(alertLabels[alert.kind]);
    activeAlarms.set(machine.id, reasons);
  }
  for (const machine of machines) {
    const free = freshDiskFreeBytes(machine);
    if (
      snapshot &&
      free !== null &&
      free < snapshot.thresholds.disk_free_bytes
    ) {
      activeAlarms.set(machine.id, [
        t("fleetMonitor.lowDiskSpace", {
          limit: snapshot.thresholds.disk_free_bytes / 1024 ** 3,
        }),
        ...(activeAlarms.get(machine.id) ?? []),
      ]);
    }
  }
  return { alertLabels, machines, alarms, machinesById, activeAlarms };
}
