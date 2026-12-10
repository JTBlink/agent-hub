import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatCompactCount } from "../../lib/formatCompactCount";
import { cn } from "../../utils";
import { otherProjectColor, projectChartColors } from "./chartColors";
import type { ProjectUsage } from "./projectUsage";

const metrics = ["tokens", "uncachedInput", "failures"] as const;
const previewLimit = 3;
const metricLabels = {
  tokens: "traces.tokenUsage",
  uncachedInput: "traces.usage.uncachedInput",
  failures: "traces.usage.projects.failureMetric",
} as const;

export function ProjectUsageChart({
  projects,
  selected,
  onSelect,
}: {
  projects: readonly ProjectUsage[];
  selected?: ProjectUsage;
  onSelect: (folder: string | null | undefined) => void;
}) {
  const { t, i18n } = useTranslation();
  const [metric, setMetric] = useState<(typeof metrics)[number]>("tokens");
  const [expanded, setExpanded] = useState(false);
  const title = useId();
  const listId = useId();
  const numbers = new Intl.NumberFormat(i18n.language);
  const percent = new Intl.NumberFormat(i18n.language, {
    style: "percent",
    maximumFractionDigits: 1,
  });
  const total = projects.reduce((sum, project) => sum + project[metric], 0);
  const ranked = projects
    .filter((project) => project[metric] > 0)
    .sort(
      (a, b) =>
        b[metric] - a[metric] || (a.folder ?? "").localeCompare(b.folder ?? ""),
    )
    .map((project, index) => ({
      project,
      color: projectChartColors[index] ?? otherProjectColor,
    }));
  const stops: string[] = [];
  let start = 0;
  const leadingProjects = ranked.slice(0, previewLimit);
  for (const { project, color } of leadingProjects) {
    const end = start + project[metric] / total;
    stops.push(`${color} ${start * 100}% ${end * 100}%`);
    start = end;
  }
  const remaining = ranked.length - leadingProjects.length;
  if (remaining > 0) stops.push(`${otherProjectColor} ${start * 100}% 100%`);
  const visible = expanded ? ranked : leadingProjects;

  return (
    <section
      aria-labelledby={title}
      className="trace-project-distribution min-w-0 border-t border-border p-4 sm:px-5"
    >
      <h2 id={title} className="text-sm font-semibold">
        {t("traces.usage.projects.title")}
      </h2>
      <p className="mt-1 text-xs text-muted">
        {t("traces.usage.projects.scope")}
      </p>
      <div
        role="group"
        aria-label={t("traces.usage.projects.metric")}
        className="mt-2 flex flex-wrap gap-1"
      >
        {metrics.map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={key === metric}
            onClick={() => {
              if (key !== metric) setExpanded(false);
              setMetric(key);
            }}
            className={cn(
              "app-button-ghost px-2 py-1 text-xs",
              key === metric && "bg-surface-active text-primary",
            )}
          >
            {t(metricLabels[key])}
          </button>
        ))}
      </div>
      {metric === "uncachedInput" && (
        <p className="mt-2 text-xs text-muted">
          {t("traces.usage.projects.uncachedScope")}
        </p>
      )}
      {total === 0 && (
        <p className="mt-2 text-xs text-muted">
          {t(`traces.usage.projects.empty.${metric}`)}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        {stops.length > 0 && (
          <div
            aria-hidden="true"
            className="mx-auto size-24 shrink-0 rounded-full"
            style={{ background: `conic-gradient(${stops.join(", ")})` }}
          />
        )}
        <ul
          id={listId}
          className={cn(
            "min-w-[min(100%,12rem)] flex-1 divide-y divide-border-subtle",
            expanded && "max-h-64 overflow-y-auto",
          )}
          data-usage-share-expand
        >
          {visible.map(({ project, color }) => {
            const { folder } = project;
            const value = project[metric];
            const label = folder ?? t("traces.usage.projects.unknown");
            const fraction = total > 0 ? value / total : 0;
            const amount = formatCompactCount(value, numbers);
            return (
              <li key={folder ?? ""}>
                <button
                  type="button"
                  aria-pressed={project === selected}
                  onClick={() =>
                    onSelect(project === selected ? undefined : folder)
                  }
                  className={cn(
                    "grid w-full grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 rounded px-1.5 py-2 text-left text-xs focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
                    project === selected
                      ? "bg-surface-active"
                      : "hover:bg-surface-hover",
                  )}
                >
                  <span className="flex min-w-0 items-baseline gap-2 font-medium">
                    <span
                      aria-hidden="true"
                      className="size-2 shrink-0 self-center rounded-full"
                      style={{ backgroundColor: color }}
                    />
                    <span title={label} className="min-w-0 truncate">
                      {label}
                    </span>
                  </span>
                  <span title={numbers.format(value)} className="tabular-nums">
                    {metric === "failures"
                      ? t("traces.usage.projects.failures", {
                          count: value,
                          value: amount,
                        })
                      : `${amount} ${t("traces.tokens")}`}
                    <span className="ml-2 text-muted">
                      {percent.format(fraction)}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      {remaining > 0 && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => setExpanded(!expanded)}
          className="app-button-ghost mt-2 px-2 py-1 text-xs"
        >
          {expanded
            ? t("traces.usage.projects.showLess")
            : t("traces.usage.projects.showMore", { count: remaining })}
        </button>
      )}
    </section>
  );
}
