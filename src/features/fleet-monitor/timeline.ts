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
export type MetricThresholds = Record<"cpu" | "memory" | "disk", number>;

export function samplePercent(value: number | null | undefined) {
  return value == null || !Number.isFinite(value)
    ? null
    : Math.max(0, Math.min(value, 100));
}

/** Preserve missing readings and discontinuities when building chart lines. */
export function metricSegments(
  history: readonly FleetSample[],
  metric: MetricKey,
  start: number,
  end: number,
) {
  const segments: { at: number; value: number }[][] = [];
  let segment: { at: number; value: number }[] = [];
  for (const sample of history) {
    if (sample.at < start || sample.at > end) continue;
    const value = samplePercent(sample[metric]);
    const previous = segment.at(-1);
    if (value === null || (previous && sample.at - previous.at > 125_000)) {
      if (segment.length) segments.push(segment);
      segment = [];
    }
    if (value !== null) segment.push({ at: sample.at, value });
  }
  if (segment.length) segments.push(segment);
  return segments;
}
