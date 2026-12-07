import { useEffect, useRef, useState } from "react";
import {
  history,
  metrics,
  thresholds,
  type Machine,
  type Metric,
  type Range,
} from "./fixtures";
import { percent } from "./format";

export function Status({ state }: { state: string }) {
  return (
    <span className="status" data-state={state}>
      <i aria-hidden="true" />
      {state}
    </span>
  );
}

export function MetricReading({
  machine,
  metric,
}: {
  machine: Machine;
  metric: Metric;
}) {
  const index = metrics.indexOf(metric);
  const value = machine.used?.[index];
  const samples =
    metric === "磁盘"
      ? []
      : history(machine, metric, "30 分钟").filter(
          (_, index) => index % 3 === 0,
        );
  return (
    <span className="reading" data-alert={machine.alert?.metric === metric}>
      {samples.length > 0 && (
        <span className="sparkline" aria-hidden="true">
          {samples.map((point, index) => (
            <i key={index} style={{ height: `${Math.max(12, point)}%` }} />
          ))}
        </span>
      )}
      <span>{percent(value)}</span>
    </span>
  );
}

function sampleTime(sampledAt: string, minutesAgo: number) {
  const [hours, minutes] = sampledAt.split(":").map(Number);
  const dayMinute = (hours * 60 + minutes - minutesAgo + 1440) % 1440;
  return [Math.floor(dayMinute / 60), dayMinute % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

export function Trend({
  machine,
  range,
  metric,
}: {
  machine: Machine;
  range: Range;
  metric: Metric;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [minute, setMinute] = useState<number | null>(null);
  const selected = history(machine, metric, range);
  const comparisonMetric =
    metric === "CPU" ? "内存" : metric === "内存" ? "CPU" : null;
  const compared = comparisonMetric
    ? history(machine, comparisonMetric, range)
    : [];
  const threshold = thresholds[metrics.indexOf(metric)];
  const peak = Math.max(...selected);
  const peakIndex = selected.indexOf(peak);
  const last = selected.length - 1;
  const cursor = minute ?? last;
  const selectedTime = (index: number) =>
    sampleTime(machine.sampledAt!, last - index);

  useEffect(() => {
    const target = canvas.current;
    const context = target?.getContext("2d");
    if (!target || !context) return;
    const draw = () => {
      const { width, height } = target.getBoundingClientRect();
      if (width <= 40 || height <= 32) return;
      const ratio = window.devicePixelRatio;
      target.width = width * ratio;
      target.height = height * ratio;
      context.scale(ratio, ratio);

      const style = getComputedStyle(target);
      const color = (token: string) => style.getPropertyValue(token);
      const plotWidth = width - 39;
      const plotHeight = height - 32;
      const x = (index: number) => 1 + (index * plotWidth) / last;
      const y = (value: number) => 10 + plotHeight * (1 - value / 100);
      context.fillStyle = color("--chart-alert-bg");
      context.fillRect(1, y(100), plotWidth, y(threshold) - y(100));
      const horizontal = (value: number, stroke: string) => {
        context.strokeStyle = color(stroke);
        context.beginPath();
        context.moveTo(1, y(value));
        context.lineTo(plotWidth + 1, y(value));
        context.stroke();
      };
      context.font = "11px system-ui";
      for (const value of [100, 75, 50, 25, 0]) {
        horizontal(value, "--color-border-subtle");
        context.fillStyle = color("--color-text-muted");
        context.fillText(`${value}%`, plotWidth + 7, y(value) + 4);
      }
      context.setLineDash([4, 4]);
      horizontal(threshold, "--color-warning");
      const line = (samples: number[], stroke: string, lineWidth: number) => {
        if (!samples.length) return;
        context.strokeStyle = color(stroke);
        context.lineWidth = lineWidth;
        context.beginPath();
        samples.forEach((value, index) => {
          if (index === 0) context.moveTo(x(index), y(value));
          else context.lineTo(x(index), y(value));
        });
        context.stroke();
      };
      line(compared, "--color-success", 1.5);
      context.setLineDash([]);
      line(selected, "--color-accent", 2);
      const dot = (index: number, fill: string, radius: number) => {
        context.beginPath();
        context.arc(x(index), y(selected[index]), radius, 0, Math.PI * 2);
        context.fillStyle = color(fill);
        context.fill();
      };
      dot(
        peakIndex,
        peak >= threshold ? "--color-warning" : "--color-accent",
        3,
      );
      if (minute !== null) {
        context.strokeStyle = color("--color-text-muted");
        context.lineWidth = 1;
        context.beginPath();
        context.moveTo(x(cursor), y(100));
        context.lineTo(x(cursor), y(0));
        context.stroke();
        dot(cursor, "--color-accent", 3.5);
      }
      context.fillStyle = color("--color-text-muted");
      context.fillText(`${range}前`, 1, height - 2);
      context.fillText("最后采样", plotWidth - 44, height - 2);
    };
    const size = new ResizeObserver(draw);
    const theme = new MutationObserver(draw);
    size.observe(target);
    theme.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    draw();
    return () => {
      size.disconnect();
      theme.disconnect();
    };
  });

  return (
    <>
      <div className="chart-legend">
        <span className="primary-series">{metric}</span>
        {comparisonMetric && (
          <span className="compare-series">{comparisonMetric}</span>
        )}
        <span className="threshold-series">
          {metric}阈值 {percent(threshold)}
        </span>
      </div>
      <canvas
        ref={canvas}
        role="img"
        aria-label={`${metric}趋势，峰值 ${percent(peak)}`}
        onPointerMove={(event) => {
          const bounds = event.currentTarget.getBoundingClientRect();
          const position =
            (event.clientX - bounds.left - 1) / (bounds.width - 39);
          setMinute(Math.max(0, Math.min(last, Math.round(position * last))));
        }}
        onPointerLeave={() => setMinute(null)}
      />
      <div className="chart-reading">
        <button
          type="button"
          aria-label="查看前一分钟"
          disabled={cursor === 0}
          onClick={() => setMinute(cursor - 1)}
        >
          ‹
        </button>
        <output aria-live="polite">
          {selectedTime(cursor)} {metric} {percent(selected[cursor])}
          {comparisonMetric &&
            ` / ${comparisonMetric} ${percent(compared[cursor])}`}
        </output>
        <button
          type="button"
          aria-label="查看后一分钟"
          disabled={cursor === last}
          onClick={() => setMinute(cursor + 1)}
        >
          ›
        </button>
        <span className="peak">
          峰值 {percent(peak)} <time>{selectedTime(peakIndex)}</time>
        </span>
      </div>
    </>
  );
}
