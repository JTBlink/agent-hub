import { useMemo, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ThemedSelect } from "../../components/ThemedSelect";
import { formatCompactCount } from "../../lib/formatCompactCount";
import { cn } from "../../utils";
import { ActivityHours } from "./ActivityHours";
import type { Session } from "./api";
import type { TraceDateRange, TraceRow } from "./model";
import type { ProjectUsage } from "./projectUsage";
import { ModelTokenChart } from "./UsageCharts";
import { EffortDistribution, InputCacheChart } from "./UsageDiagnosticCharts";
import { findUsageEvidence } from "./usageFindings";
import { analyzeUsage, type UsageAnalysis } from "./usageModel";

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
      <div className="flex-1">{children}</div>
      {action}
    </article>
  );
}

export function UsageDiagnostics({
  rows,
  dateRange,
  loading,
  projects,
  analysis,
  project,
  selectedId,
  open,
  onProjectChange,
}: {
  rows: readonly TraceRow[];
  dateRange: TraceDateRange;
  loading: boolean;
  projects: readonly ProjectUsage[];
  analysis: UsageAnalysis;
  project?: ProjectUsage;
  selectedId?: string;
  open: (session: Session, button: HTMLButtonElement) => void;
  onProjectChange: (folder: string | null | undefined) => void;
}) {
  const { t, i18n } = useTranslation();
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
    <section
      aria-label={t("traces.usage.title")}
      className="trace-diagnostic-layout min-w-0 space-y-4"
    >
      <section aria-label={t("traces.usage.checks.title")}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-sm font-semibold">
            {t("traces.usage.checks.title")}
          </h2>
          {projects.length > 0 && (
            <div className="w-64 max-w-full">
              <ThemedSelect
                aria-label={t("traces.usage.projects.filter")}
                value={project ? JSON.stringify(project.folder) : ""}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  onProjectChange(
                    projects.find(
                      ({ folder }) => JSON.stringify(folder) === value,
                    )?.folder,
                  );
                }}
                className="w-full"
              >
                <option value="">{t("traces.usage.projects.all")}</option>
                {projects.map(({ folder }) => (
                  <option
                    key={JSON.stringify(folder)}
                    value={JSON.stringify(folder)}
                  >
                    {folder ?? t("traces.usage.projects.unknown")}
                  </option>
                ))}
              </ThemedSelect>
            </div>
          )}
        </div>
        <div className="trace-diagnostic-lead grid gap-3">
          <DiagnosticCard title={t("traces.usage.effortShare")}>
            <EffortDistribution
              efforts={evidence.efforts}
              total={total.sessions}
            />
          </DiagnosticCard>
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
        </div>
        <div className="trace-usage-insights mt-3 grid gap-3">
          {affectedCharts.map(
            ({ key, sessions, base, sample, color, hint }) => {
              const fraction = base > 0 ? sessions / base : 0;
              return (
                <DiagnosticCard
                  key={key}
                  title={t(`traces.usage.checks.${key}`)}
                  action={openSample(sample, hint)}
                >
                  {base > 0 ? (
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 tabular-nums">
                      <span
                        className="text-2xl font-semibold"
                        style={{ color }}
                      >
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
            },
          )}
        </div>
      </section>

      <ActivityHours
        rows={diagnosticRows}
        range={dateRange}
        loading={loading}
        open={open}
      />

      <div className="trace-usage-insights grid items-start gap-3">
        <ModelTokenChart analysis={analysis} />
        {highest.length > 0 && (
          <section
            aria-label={t("traces.usage.highest")}
            className="rounded-xl border border-border bg-surface p-4"
          >
            <h2 className="text-sm font-semibold">
              {t("traces.usage.highest")}
            </h2>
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
      </div>
    </section>
  );
}
