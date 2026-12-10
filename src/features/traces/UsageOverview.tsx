import { useId, useState } from "react";
import { Coins, MessagesSquare, PanelsTopLeft, Wrench } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatCompactCount } from "../../lib/formatCompactCount";
import { cn } from "../../utils";
import { ActivityChart } from "./ActivityChart";
import { agentColors } from "./chartColors";
import {
  traceMetricLabel,
  traceMetrics,
  type TraceMetric,
  type summarizeTraces,
} from "./model";
import { ProjectUsageChart } from "./ProjectUsageChart";
import type { ProjectUsage } from "./projectUsage";
import { TokenDetails } from "./UsageCharts";
import type { Usage } from "./usageModel";

const trendPeriods = ["day", "week"] as const;
const metricIcons = {
  tokens: { icon: Coins, color: "var(--color-chart-activity)" },
  sessions: { icon: PanelsTopLeft, color: agentColors.codex },
  messages: { icon: MessagesSquare, color: "var(--color-chart-model)" },
  toolCalls: { icon: Wrench, color: agentColors.claude },
};
type UsageOverviewProps = Pick<
  ReturnType<typeof summarizeTraces>,
  "trends" | "weeklyTokens" | "periodToolErrors"
> & {
  days: number;
  usage: Usage;
  showCache: boolean;
  projects: readonly ProjectUsage[];
  selectedProject?: ProjectUsage;
  selectProject: (folder: string | null | undefined) => void;
};

export function UsageOverview({
  trends,
  weeklyTokens,
  periodToolErrors,
  days,
  usage,
  showCache,
  projects,
  selectedProject,
  selectProject,
}: UsageOverviewProps) {
  const { t, i18n } = useTranslation();
  const numbers = new Intl.NumberFormat(i18n.language);
  const trendId = useId();
  const [metric, setMetric] = useState<TraceMetric>("tokens");
  const [trendPeriod, setTrendPeriod] =
    useState<(typeof trendPeriods)[number]>("day");
  const trend = trends[metric];
  const periodControl = metric === "tokens" && days !== 365;
  const weeklyTrend =
    metric === "tokens" && (trendPeriod === "week" || days === 365);
  const periodPicker = periodControl && (
    <div
      role="group"
      aria-label={t("traces.charts.granularity")}
      className="flex gap-1"
    >
      {trendPeriods.map((period) => (
        <button
          key={period}
          type="button"
          className={cn(
            "app-button-ghost min-h-8 px-2 text-xs transition-none",
            period === trendPeriod && "bg-surface-active text-primary",
          )}
          aria-pressed={period === trendPeriod}
          onClick={() => setTrendPeriod(period)}
        >
          {t(`traces.charts.${period}`)}
        </button>
      ))}
    </div>
  );
  const trendChart = (
    <div id={trendId} className="min-w-0 border-t border-border">
      <ActivityChart
        key={`${metric}:${days}`}
        metric={metric}
        periods={weeklyTrend ? weeklyTokens : trend.periods}
        total={showCache ? trend.total : undefined}
        weekly={weeklyTrend || days === 365}
        actions={periodPicker}
      />
    </div>
  );

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface">
      <div
        role="group"
        aria-label={t("traces.chartMetrics")}
        className="trace-usage-metrics grid gap-px bg-border"
      >
        {traceMetrics.map((key) => {
          const value = trends[key].total;
          const { icon: Icon, color } = metricIcons[key];
          return (
            <button
              key={key}
              type="button"
              aria-pressed={metric === key}
              aria-controls={trendId}
              onClick={() => setMetric(key)}
              title={
                key === "tokens"
                  ? formatCompactCount(value, numbers)
                  : numbers.format(value)
              }
              className="relative flex min-w-0 flex-col items-start bg-surface px-4 py-3 text-left outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent sm:px-5"
              style={
                key === metric
                  ? {
                      backgroundColor: `color-mix(in srgb, ${color} 14%, var(--color-surface))`,
                    }
                  : undefined
              }
            >
              {key === metric && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-0.5"
                  style={{ backgroundColor: color }}
                />
              )}
              <span className="flex items-center gap-1.5 text-xs font-medium text-secondary">
                <Icon
                  className="size-3.5 shrink-0"
                  style={{ color }}
                  aria-hidden="true"
                />
                {t(traceMetricLabel(key))}
              </span>
              <span className="mt-1 text-2xl font-semibold tabular-nums">
                {formatCompactCount(value, numbers)}
              </span>
              {key === "toolCalls" && periodToolErrors > 0 && (
                <span
                  className="mt-0.5 text-xs text-danger"
                  title={t("traces.toolFailuresHint")}
                >
                  {t("traces.errors", {
                    count: periodToolErrors,
                    value: formatCompactCount(periodToolErrors, numbers),
                  })}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <TokenDetails usage={usage} showCache={showCache} />
      <div className="trace-usage-overview grid min-w-0">
        {trendChart}
        <ProjectUsageChart
          projects={projects}
          selected={selectedProject}
          onSelect={selectProject}
        />
      </div>
    </div>
  );
}
