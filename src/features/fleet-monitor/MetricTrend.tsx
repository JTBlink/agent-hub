import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  metricSegments,
  type FleetSample,
  type MetricKey,
  type MetricThresholds,
} from "./timeline";

const height = 220;
const bottom = 185;
const left = 32;

function thresholdFor(key: MetricKey, thresholds: MetricThresholds) {
  switch (key) {
    case "cpu_percent":
      return thresholds.cpu;
    case "memory_percent":
      return thresholds.memory;
    case "disk_percent":
      return thresholds.disk;
  }
}

export function MetricTrend({
  metric,
  titles,
  thresholds,
  memoryPressureAvailable,
  history,
  range,
  end,
}: {
  metric: MetricKey;
  titles: Record<MetricKey, string>;
  thresholds: MetricThresholds;
  memoryPressureAvailable: boolean;
  history: readonly FleetSample[];
  range: number;
  end: number;
}) {
  const { t, i18n } = useTranslation();
  const labelId = useId();
  const chartRef = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(500);
  const right = width - 40;
  const start = end - range;
  const metrics: MetricKey[] =
    metric === "disk_percent" ? [metric] : ["cpu_percent", "memory_percent"];
  const series = metrics.map((key) => {
    const segments = metricSegments(history, key, start, end);
    const points = segments.flat();
    const peak = points.reduce<(typeof points)[number] | null>(
      (max, point) => (!max || point.value > max.value ? point : max),
      null,
    );
    return {
      key,
      segments,
      peak,
      threshold:
        key === "memory_percent" && memoryPressureAvailable
          ? null
          : thresholdFor(key, thresholds),
    };
  });
  const formatTime = new Intl.DateTimeFormat(i18n.language, {
    hour: "2-digit",
    minute: "2-digit",
  });
  const percentage = new Intl.NumberFormat(i18n.language, {
    style: "percent",
    maximumFractionDigits: 1,
  });
  const percent = (value: number) => percentage.format(value / 100);
  const x = (at: number) => left + ((at - start) / range) * (right - left);
  const y = (value: number) => bottom - (value / 100) * (bottom - 12);
  const hasSamples = series.some(({ peak }) => peak);

  useEffect(() => {
    const chart = chartRef.current;
    if (!hasSamples || !chart || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      setWidth(Math.max(120, Math.round(entry.contentRect.width)));
    });
    observer.observe(chart);
    return () => observer.disconnect();
  }, [hasSamples]);

  if (!hasSamples) {
    return (
      <p className="p-3 text-sm text-muted">
        {t("fleetMonitor.noHistory", "No samples in this time range.")}
      </p>
    );
  }

  return (
    <figure className="mt-2 min-w-0">
      <figcaption id={labelId} className="sr-only">
        {t("fleetMonitor.metricTrend", "{{metric}} usage over time", {
          metric: metrics.map((key) => titles[key]).join(" / "),
        })}
      </figcaption>
      <svg
        ref={chartRef}
        viewBox={`0 0 ${width} ${height}`}
        height={height}
        role="img"
        aria-labelledby={labelId}
        className="block w-full"
      >
        {[0, 25, 50, 75, 100].map((value) => (
          <g key={value} className="text-muted">
            <line
              x1={left}
              x2={right}
              y1={y(value)}
              y2={y(value)}
              className="stroke-border-subtle"
            />
            <text
              x={right + 5}
              y={y(value) + 4}
              fill="currentColor"
              fontSize="11"
            >
              {value}%
            </text>
          </g>
        ))}
        {series.map(({ key, segments, peak, threshold }) => (
          <g
            key={key}
            className={
              key === "memory_percent" ? "text-success" : "text-accent"
            }
          >
            {peak && key === metric && threshold !== null && (
              <line
                x1={left}
                x2={right}
                y1={y(threshold)}
                y2={y(threshold)}
                className="stroke-warning"
                strokeDasharray="5 4"
                opacity="0.8"
              />
            )}
            {segments.map((points) =>
              points.length === 1 ? (
                <circle
                  key={points[0].at}
                  cx={x(points[0].at)}
                  cy={y(points[0].value)}
                  r="2"
                  fill="currentColor"
                />
              ) : (
                <polyline
                  key={points[0].at}
                  points={points
                    .map(({ at, value }) => `${x(at)},${y(value)}`)
                    .join(" ")}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={key === metric ? 2 : 1.5}
                  strokeDasharray={key === "memory_percent" ? "4 3" : undefined}
                  vectorEffect="non-scaling-stroke"
                />
              ),
            )}
            {peak && (
              <circle
                cx={x(peak.at)}
                cy={y(peak.value)}
                r="3"
                fill="currentColor"
              />
            )}
          </g>
        ))}
        {[start, start + range / 2, end].map((at) => (
          <text
            key={at}
            x={x(at)}
            y={205}
            fill="currentColor"
            textAnchor="middle"
            fontSize="11"
            className="text-muted"
          >
            {formatTime.format(at)}
          </text>
        ))}
      </svg>
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs tabular-nums text-muted">
        {series.map(({ key, peak, threshold }) => (
          <li key={key} className="flex flex-wrap items-center gap-x-1.5">
            <span
              aria-hidden="true"
              className={
                key === "memory_percent"
                  ? "w-3 border-t border-dashed border-success"
                  : "w-3 border-t border-accent"
              }
            />
            <span>{titles[key]}</span>
            {peak && (
              <span>
                {t("fleetMonitor.peak", "Peak {{value}} at {{time}}", {
                  value: percent(peak.value),
                  time: formatTime.format(peak.at),
                })}
              </span>
            )}
            {peak && key === metric && threshold !== null && (
              <span className="text-warning">
                {t("fleetMonitor.threshold", "Alert threshold {{value}}", {
                  value: percent(threshold),
                })}
              </span>
            )}
          </li>
        ))}
      </ul>
    </figure>
  );
}
