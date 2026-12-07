import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { HelpTooltip } from "../../components/HelpTooltip";
import { formatCompactCount } from "../../lib/formatCompactCount";
import { cn } from "../../utils";
import { effortName, type TraceRow } from "./model";
import { UsageBreakdownTable } from "./UsageBreakdownTable";
import {
  analyzeUsage,
  modelFamilies,
  modelUsageFamily,
  type ModelFamily,
  type UsageAnalysis,
} from "./usageModel";

const knownEfforts = [
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultra",
  "persistent",
];

export function ModelUsage({
  analysis,
  rows,
}: {
  analysis: UsageAnalysis;
  rows: readonly TraceRow[];
}) {
  const { t, i18n } = useTranslation();
  const [family, setFamily] = useState<ModelFamily | "all">("all");
  const selected =
    family !== "all" && analysis.families.has(family) ? family : "all";
  const visible = useMemo(
    () =>
      selected === "all"
        ? analysis
        : analyzeUsage(
            rows.filter((row) => modelUsageFamily(row) === selected),
          ),
    [analysis, rows, selected],
  );
  const numbers = new Intl.NumberFormat(i18n.language);
  const percent = new Intl.NumberFormat(i18n.language, {
    style: "percent",
    maximumFractionDigits: 1,
  });
  const amount = (value: number) => formatCompactCount(value, numbers);
  const share = (value: number, total: number) =>
    total > 0 ? percent.format(value / total) : "—";
  const options = [
    { key: "all" as const, usage: analysis.modelTotal },
    ...modelFamilies.flatMap((key) => {
      const usage = analysis.families.get(key);
      return usage ? [{ key, usage }] : [];
    }),
  ];
  const excluded = analysis.total.sessions - analysis.modelTotal.sessions;
  const recordedEfforts = new Set(visible.efforts.map(({ effort }) => effort));
  const effortRows = [
    ...visible.efforts,
    ...knownEfforts
      .filter((effort) => !recordedEfforts.has(effort))
      .map((effort) => ({ effort, sessions: 0, tokens: 0 })),
  ];

  if (analysis.modelTotal.sessions === 0) {
    return (
      <p
        role="status"
        className="rounded-xl border border-border bg-surface p-5 text-sm text-muted"
      >
        {t("traces.usage.noModelUsage")}
      </p>
    );
  }

  return (
    <section
      aria-label={t("traces.usage.models")}
      className="min-w-0 space-y-4"
    >
      <div
        role="group"
        aria-label={t("traces.usage.modelFamilies")}
        className="grid grid-cols-2 gap-2 2xl:grid-cols-3"
      >
        {options.map(({ key, usage }) => (
          <button
            type="button"
            key={key}
            aria-pressed={key === selected}
            onClick={() => setFamily(key)}
            className={cn(
              "min-w-0 rounded-xl border p-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
              key === selected
                ? "border-accent-border bg-surface-active"
                : "border-border bg-surface hover:bg-surface-hover",
            )}
          >
            <span className="block truncate text-sm font-medium">
              {t(`traces.usage.families.${key}`)}
            </span>
            <span
              title={numbers.format(usage.tokens)}
              className="mt-1 block tabular-nums"
            >
              {amount(usage.tokens)} {t("traces.tokens")}
            </span>
            <span className="mt-1 flex flex-wrap justify-between gap-x-2 text-xs tabular-nums text-muted">
              <span>
                {t("traces.usage.sessionCount", {
                  value: amount(usage.sessions),
                })}
              </span>
              <span aria-label={t("traces.usage.tokenShare")}>
                {share(usage.tokens, analysis.modelTotal.tokens)}
              </span>
            </span>
          </button>
        ))}
      </div>
      {excluded > 0 && (
        <p className="text-xs text-muted">
          {t("traces.usage.modelCoverage", {
            count: excluded,
            value: amount(excluded),
          })}
        </p>
      )}
      <section
        aria-label={t("traces.usage.effortShare")}
        className="rounded-xl border border-border bg-surface"
      >
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold">
            {t("traces.usage.effortShare")}
          </h2>
          <HelpTooltip label={t("traces.usage.effortDefaults")}>
            {t("traces.usage.effortDefaults")}
          </HelpTooltip>
        </div>
        <div className="max-h-72 overflow-auto">
          <table className="w-full min-w-[30rem] text-left text-xs">
            <thead className="border-b border-border-subtle text-secondary">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">
                  {t("traces.usage.effort")}
                </th>
                <th scope="col" className="px-2 py-2 text-right font-medium">
                  {t("traces.sessions")}
                </th>
                <th scope="col" className="px-2 py-2 text-right font-medium">
                  {t("traces.tokens")}
                </th>
                <th
                  scope="col"
                  className="w-[28%] px-2 py-2 text-right font-medium"
                >
                  {t("traces.usage.tokenShare")}
                </th>
                <th scope="col" className="px-4 py-2 text-right font-medium">
                  {t("traces.usage.sessionShare")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle tabular-nums">
              {effortRows.map((group) => (
                <tr key={group.effort ?? ""}>
                  <th scope="row" className="px-4 py-2.5 text-left font-medium">
                    {group.effort === "default"
                      ? t("traces.usage.effortDefault")
                      : group.effort
                        ? effortName(group.effort)
                        : t("traces.usage.effortUnrecorded")}
                  </th>
                  <td
                    title={numbers.format(group.sessions)}
                    className="px-2 py-2.5 text-right"
                  >
                    {amount(group.sessions)}
                  </td>
                  <td
                    title={numbers.format(group.tokens)}
                    className="px-2 py-2.5 text-right"
                  >
                    {amount(group.tokens)}
                  </td>
                  <td className="px-2 py-2.5">
                    <div className="flex items-center justify-end gap-2">
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-20 overflow-hidden rounded-full bg-background"
                      >
                        <span
                          className="block h-full rounded-full bg-accent"
                          style={{
                            width: `${visible.modelTotal.tokens > 0 ? (group.tokens / visible.modelTotal.tokens) * 100 : 0}%`,
                          }}
                        />
                      </span>
                      <span className="min-w-10 text-right">
                        {share(group.tokens, visible.modelTotal.tokens)}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {share(group.sessions, visible.modelTotal.sessions)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <UsageBreakdownTable groups={visible.models} by="model" />
    </section>
  );
}
