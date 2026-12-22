import { invoke } from "@tauri-apps/api/core";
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

export function fleetMonitorSnapshot(
  session?: string,
  foreground = true,
  force = false,
) {
  return invoke<FleetSnapshot>("fleet_monitor_snapshot", {
    session,
    foreground,
    force,
  });
}

export function markFleetAlertsRead(ids?: readonly string[]) {
  return invoke<void>("fleet_monitor_mark_read", { ids });
}

export function fleetMonitorProcesses(session: string, machineId: string) {
  return invoke<FleetProcess[]>("fleet_monitor_processes", {
    session,
    machineId,
  });
}

export interface FleetSettings {
  background: boolean;
  notifications: boolean;
}

export function fleetMonitorSettings(settings: Partial<FleetSettings> = {}) {
  return invoke<FleetSettings>("fleet_monitor_settings", { ...settings });
}
