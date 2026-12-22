export interface FleetSample {
  at: number;
  cpu_percent: number | null;
  memory_percent: number | null;
  memory_pressure: "normal" | "warning" | "critical" | null;
  disk_percent: number | null;
  memory_used_bytes: number | null;
  memory_total_bytes: number | null;
  memory_available_bytes?: number | null;
  disk_used_bytes: number | null;
  disk_total_bytes: number | null;
}

export const metricKeys = [
  "cpu_percent",
  "memory_percent",
  "disk_percent",
] as const;
export type MetricKey = (typeof metricKeys)[number];
export interface MetricThresholds {
  cpu: number;
  memory: number;
  disk_free_bytes: number;
}
