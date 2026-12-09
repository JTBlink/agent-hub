import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatCompactCount } from "../../lib/formatCompactCount";
import { cn } from "../../utils";
import { otherProjectColor, projectChartColors } from "./chartColors";
import type { ProjectUsage } from "./projectUsage";
import { UsageBar } from "./UsageBar";

const metrics = ["tokens", "uncachedInput", "failures"] as const;
const smallShare = 0.01;
const metricLabels = {
  tokens: "traces.tokenUsage",
  uncachedInput: "traces.usage.uncachedInput",
  failures: "traces.usage.projects.failureMetric",
} as const;
const metricColors = {
  uncachedInput: "var(--color-chart-reference)",
  failures: "var(--color-danger)",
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
  const [showSmallProjects, setShowSmallProjects] = useState(false);
  const title = useId();
  const listId = useId();
  const numbers = new Intl.NumberFormat(i18n.language);
  const percent = new Intl.NumberFormat(i18n.language, {
    style: "percent",
    maximumFractionDigits: 1,
  });
  if (projects.length === 0) return null;
  const total = projects.reduce((sum, project) => sum + project[metric], 0);
  const ranked = projects
    .filter((project) => project[metric] > 0 || project === selected)
    .sort(
      (a, b) =>
        b[metric] - a[metric] || (a.folder ?? "").localeCompare(b.folder ?? ""),
    )
    .map((project, index) => ({
      project,
      color:
        metric === "tokens"
          ? (projectChartColors[index] ?? otherProjectColor)
          : metricColors[metric],
    }));
  const isSmall = (project: ProjectUsage) =>
    project !== selected && project[metric] / total < smallShare;
  const smallCount = ranked.filter(({ project }) => isSmall(project)).length;
  const visible = showSmallProjects
    ? ranked
    : ranked.filter(({ project }) => !isSmall(project));

  return (
    <section
      aria-labelledby={title}
      className="min-w-0 rounded-xl border border-border bg-surface p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={title} className="text-sm font-semibold">
          {t("traces.usage.projects.title")}
        </h2>
        <button
          type="button"
          aria-pressed={!selected}
          onClick={() => onSelect(undefined)}
          className={cn(
            "app-button-ghost px-2 py-1 text-xs",
            !selected && "bg-surface-active",
          )}
        >
          {t("traces.usage.projects.all")}
        </button>
      </div>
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
              if (key !== metric) setShowSmallProjects(false);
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
      <ul id={listId} className="mt-2 max-h-72 space-y-0.5 overflow-y-auto">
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
                  "grid w-full grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1.5 rounded px-2 py-2 text-left text-xs focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
                  project === selected
                    ? "bg-surface-active"
                    : "hover:bg-surface-hover",
                )}
              >
                <span title={label} className="truncate font-medium">
                  {label}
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
                <span className="col-span-2">
                  <UsageBar fraction={fraction} color={color} />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {smallCount > 0 && (
        <button
          type="button"
          aria-expanded={showSmallProjects}
          aria-controls={listId}
          onClick={() => setShowSmallProjects(!showSmallProjects)}
          className="app-button-ghost mt-2 px-2 py-1 text-xs"
        >
          {showSmallProjects
            ? t("traces.usage.projects.hideSmall")
            : t("traces.usage.projects.showSmall", {
                count: smallCount,
                threshold: percent.format(smallShare),
              })}
        </button>
      )}
    </section>
  );
}
