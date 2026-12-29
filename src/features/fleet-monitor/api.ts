import { invoke, type InvokeArgs } from "@tauri-apps/api/core";
import i18n from "i18next";
import { isAppError } from "../../lib/error";
import type { FleetSample, MetricThresholds } from "./timeline";

export interface FleetVolume {
  mount: string;
  total_bytes: number;
  available_bytes: number;
}

export interface FleetMachine {
  volumes?: FleetVolume[];
  id: string;
  name: string;
  local: boolean;
  hostname?: string | null;
  automation_device_id?: string | null;
  ip_addresses?: string[];
  connection: "online" | "offline" | "unknown";
  sampling: "pending" | "fresh" | "stale" | "unavailable";
  os: string | null;
  arch: string | null;
  cpu_topology?: {
    logical: number | null;
    physical: number | null;
  };
  sample: FleetSample | null;
  history: FleetSample[];
  observed_at: number;
  last_attempt_at: number | null;
}

export interface FleetAlert {
  id: string;
  machine_id: string;
  machine_name: string;
  session: string | null;
  peak_percent: number | null;
  kind: "cpu" | "memory" | "disk" | "sampling" | "offline";
  started_at: number;
  updated_at: number;
  resolved_at: number | null;
  read: boolean;
}

export interface FleetSnapshot {
  session: string;
  refreshing: boolean;
  loaded: boolean;
  thresholds: MetricThresholds;
  sources: { id: string; name: string }[];
  machines: FleetMachine[];
  alerts: FleetAlert[];
  unread: number;
  error: string | null;
}

export interface FleetProcess {
  pid: number;
  name: string;
  cpu_percent: number | null;
  memory_bytes: number | null;
}

async function fleetRequest<T>(command: string, args: InvokeArgs) {
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    if (
      isAppError(error) &&
      error.kind === "io" &&
      error.message === "fleet_monitor.collector_busy"
    )
      throw { ...error, message: i18n.t("fleetMonitor.collectorBusy") };
    throw error;
  }
}

export function fleetMonitorSnapshot(
  session?: string,
  foreground = true,
  force = false,
) {
  return fleetRequest<FleetSnapshot>("fleet_monitor_snapshot", {
    session,
    foreground,
    force,
  });
}

export function markFleetAlertsRead(ids?: readonly string[]) {
  return fleetRequest<void>("fleet_monitor_mark_read", { ids });
}

export function fleetMonitorProcesses(session: string, machineId: string) {
  return fleetRequest<FleetProcess[]>("fleet_monitor_processes", {
    session,
    machineId,
  });
}

export interface FleetSettings {
  background: boolean;
  notifications: boolean;
}

export function fleetMonitorSettings(settings: Partial<FleetSettings> = {}) {
  return fleetRequest<FleetSettings>("fleet_monitor_settings", { ...settings });
}

export interface FleetHardware {
  system: string[];
  os: string[];
  cpu: string[];
  gpu: string[];
  disk: string[];
  slots: number | null;
  modules: {
    locator: string;
    size: string;
    kind: string;
    speed: string;
    manufacturer: string;
    part: string;
    empty: boolean;
  }[];
}

export function fleetMonitorHardware(
  session: string,
  machine: Pick<FleetMachine, "id" | "os">,
) {
  return fleetRequest<FleetHardware>("fleet_monitor_hardware", {
    session,
    machineId: machine.id,
    os: machine.os,
  });
}
