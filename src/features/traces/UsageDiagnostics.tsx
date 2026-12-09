import { useMemo, useState, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatCompactCount } from "../../lib/formatCompactCount";
import { cn } from "../../utils";
import type { Session } from "./api";
import type { TraceRow } from "./model";
import { ProjectUsageChart } from "./ProjectUsageChart";
import type { ProjectUsage } from "./projectUsage";
import { EffortAverageChart, InputCacheChart } from "./UsageDiagnosticCharts";
import { findUsageEvidence } from "./usageFindings";
import { analyzeUsage, type UsageAnalysis } from "./usageModel";

const effortLabels = { high: "High+", medium: "Medium" };

function DiagnosticCard({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <article className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-surface p-4">
      <h3 className="text-sm font-semibold">{title}</h3>
      <div className="flex-1 space-y-2">{children}</div>
      {action}
    </article>
  );
}

export function UsageDiagnostics({
  rows,
  projects,
  analysis,
  selectedId,
  open,
  onProjectChange,
}: {
  rows: readonly TraceRow[];
  projects: readonly ProjectUsage[];
  analysis: UsageAnalysis;
  selectedId?: string;
  open: (session: Session, button: HTMLButtonElement) => void;
  onProjectChange: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [folder, setFolder] = useState<string | null>();
  const project = projects.find((group) => group.folder === folder);
  const { total, highest } = useMemo(
    () => (project ? analyzeUsage(project.rows) : analysis),
    [analysis, project],
  );
  const diagnosticRows = project?.rows ?? rows;
  const evidence = useMemo(
    () => findUsageEvidence(diagnosticRows),
    [diagnosticRows],
  );
  const numbers = new Intl.NumberFormat(i18n.language);
  const percent = new Intl.NumberFormat(i18n.language, {
    style: "percent",
    maximumFractionDigits: 1,
  });
  const amount = (value: number) => formatCompactCount(value, numbers);
  const openSample = (row: TraceRow | undefined, hint: string) =>
    row && (
      <div className="space-y-1">
        <p className="text-xs leading-relaxed text-muted">{hint}</p>
        <button
          type="button"
          aria-pressed={selectedId === row.session.id}
          title={row.session.title ?? t("traces.untitled")}
          onClick={(event) => open(row.session, event.currentTarget)}
          className="app-button-ghost -ml-2 inline-flex items-center gap-1.5 px-2 py-1 text-xs"
        >
          {t("traces.usage.checks.openSample")}
          <ArrowRight aria-hidden="true" className="size-3.5" />
        </button>
      </div>
    );
  const comparison = evidence.comparison;
  const averages =
    comparison &&
    [
      {
        label: effortLabels.medium,
        color: "var(--color-chart-reference)",
        ...comparison.medium,
      },
      {
        label: effortLabels.high,
        color: "var(--color-chart-model)",
        ...comparison.high,
      },
    ].map(({ label, color, sessions, input }) => ({
      label,
      color,
      sessions,
      average: input / sessions,
    }));
  const extraInput = comparison
    ? Math.round(
        comparison.high.input / comparison.high.sessions -
          comparison.medium.input / comparison.medium.sessions,
      )
    : 0;
  const affectedCharts = [
    {
      key: "context" as const,
      sessions: evidence.multiDaySessions,
      base: total.sessions,
      sample: evidence.oldestContextSample?.row,
      color: "var(--color-chart-codex)",
      hint: t("traces.usage.checks.contextAction", {
        days: evidence.oldestContextSample?.days,
      }),
    },
    {
      key: "tools" as const,
      sessions: evidence.failedSessions,
      base: evidence.toolSessions,
      sample: evidence.failureSample,
      color: "var(--color-danger)",
      hint: t("traces.usage.checks.toolsAction", {
        value: amount(evidence.failureSample?.counts.errors ?? 0),
      }),
    },
  ];

  return (
    <section aria-label={t("traces.usage.title")} className="min-w-0 space-y-4">
      <ProjectUsageChart
        projects={projects}
        selected={project}
        onSelect={(next) => {
          if (next !== project?.folder) onProjectChange();
          setFolder(next);
        }}
      />
      <section
        aria-label={t("traces.usage.checks.title")}
        className="grid gap-3 md:grid-cols-2"
      >
        <DiagnosticCard
          title={t("traces.usage.checks.cache")}
          action={openSample(
            evidence.uncachedSample?.row,
            t("traces.usage.checks.cacheAction", {
              value: amount(evidence.uncachedSample?.amount ?? 0),
            }),
          )}
        >
          <InputCacheChart usage={total} />
        </DiagnosticCard>

        <DiagnosticCard
          title={`${effortLabels.high} vs ${effortLabels.medium}`}
          action={openSample(
            comparison?.sample?.row,
            extraInput > 0
              ? t("traces.usage.checks.effortExtraInput", {
                  value: amount(extraInput),
                })
              : t("traces.usage.checks.effortAction"),
          )}
        >
          {averages && comparison ? (
            <>
              <p
                className="break-words text-xs text-muted"
                title={comparison.folder}
              >
                {t("traces.usage.checks.effortBasis", {
                  model: comparison.model,
                })}
              </p>
              <EffortAverageChart averages={averages} />
            </>
          ) : (
            <p className="text-xs text-muted">
              {t("traces.usage.checks.effortMissing")}
            </p>
          )}
        </DiagnosticCard>

        {affectedCharts.map(({ key, sessions, base, sample, color, hint }) => {
          const fraction = base > 0 ? sessions / base : 0;
          return (
            <DiagnosticCard
              key={key}
              title={t(`traces.usage.checks.${key}`)}
              action={openSample(sample, hint)}
            >
              {base > 0 ? (
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 tabular-nums">
                  <span className="text-2xl font-semibold" style={{ color }}>
                    {percent.format(fraction)}
                  </span>
                  <span className="text-xs text-secondary">
                    {t(
                      key === "tools"
                        ? "traces.usage.checks.toolsAffected"
                        : "traces.usage.checks.affected",
                      {
                        affected: amount(sessions),
                        total: amount(base),
                      },
                    )}
                  </span>
                </div>
              ) : (
                <p className="text-xs text-muted">
                  {t("traces.usage.checks.toolsMissing")}
                </p>
              )}
            </DiagnosticCard>
          );
        })}
      </section>

      {highest.length > 0 && (
        <section
          aria-label={t("traces.usage.highest")}
          className="rounded-xl border border-border bg-surface p-4"
        >
          <h2 className="text-sm font-semibold">{t("traces.usage.highest")}</h2>
          <ol className="mt-2 divide-y divide-border-subtle">
            {highest.map(({ session, counts }, index) => {
              const title = session.title ?? t("traces.untitled");
              return (
                <li key={session.id}>
                  <button
                    type="button"
                    title={title}
                    aria-pressed={selectedId === session.id}
                    onClick={(event) => open(session, event.currentTarget)}
                    className={cn(
                      "grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 rounded-md px-2 py-2 text-left text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
                      selectedId === session.id
                        ? "bg-surface-active"
                        : "hover:bg-surface-hover",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className="w-4 text-center font-medium tabular-nums text-muted"
                    >
                      {numbers.format(index + 1)}
                    </span>
                    <span className="truncate text-secondary">{title}</span>
                    <span
                      className="whitespace-nowrap font-semibold tabular-nums"
                      title={numbers.format(counts.tokens)}
                    >
                      {amount(counts.tokens)} {t("traces.tokens")}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </section>
  );
}
