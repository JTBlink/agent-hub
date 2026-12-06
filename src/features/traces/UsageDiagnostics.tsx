import { useMemo, useState } from "react";
import { formatCompactCount } from "../../lib/formatCompactCount";
import { useTranslation } from "react-i18next";
import { cn } from "../../utils";
import type { Session } from "./api";
import { sessionModelName, type TraceRow } from "./model";
import { analyzeUsage } from "./usageModel";

type Grouping = "models" | "providers";

export function UsageDiagnostics({
  rows,
  selectedId,
  open,
}: {
  rows: readonly TraceRow[];
  selectedId?: string;
  open: (session: Session, button: HTMLButtonElement) => void;
}) {
  const { t, i18n } = useTranslation();
  const [grouping, setGrouping] = useState<Grouping>("models");
  const { total, models, providers, highest } = useMemo(
    () => analyzeUsage(rows),
    [rows],
  );
  const numbers = new Intl.NumberFormat(i18n.language);
  const percent = new Intl.NumberFormat(i18n.language, {
    style: "percent",
    maximumFractionDigits: 1,
  });
  const quantity = (count: number, recorded: number) =>
    recorded > 0 ? formatCompactCount(count, numbers) : "—";
  const exactQuantity = (count: number, recorded: number) =>
    recorded > 0 ? numbers.format(count) : undefined;
  const ratio = (numerator: number, denominator: number) =>
    denominator > 0 ? percent.format(numerator / denominator) : "—";
  const metrics = [
    [
      t("traces.tokenInput"),
      quantity(total.input, total.splitSessions),
      exactQuantity(total.input, total.splitSessions),
    ],
    [
      t("traces.tokenOutput"),
      quantity(total.output, total.splitSessions),
      exactQuantity(total.output, total.splitSessions),
    ],
    [t("traces.usage.cacheRatio"), ratio(total.cacheRead, total.cacheInput)],
  ];
  const groups = grouping === "models" ? models : providers;

  return (
    <section aria-label={t("traces.usage.title")} className="min-w-0 space-y-4">
      <div className="rounded-xl border border-border bg-surface">
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-t-xl bg-border sm:grid-cols-3">
          {metrics.map(([label, value, exact]) => (
            <div key={label} className="bg-surface px-4 py-3">
              <dt className="text-xs text-secondary">{label}</dt>
              <dd
                title={exact}
                className="mt-1 break-words text-lg font-semibold tabular-nums"
              >
                {value}
              </dd>
            </div>
          ))}
        </dl>
        <p className="border-t border-border px-4 py-2 text-xs leading-relaxed text-muted">
          {t("traces.usage.scope")}{" "}
          {t("traces.usage.coverage", {
            sessions: formatCompactCount(total.sessions, numbers),
            split: formatCompactCount(total.splitSessions, numbers),
            cache: formatCompactCount(total.cacheSessions, numbers),
          })}
        </p>
      </div>
      {groups.length > 0 && (
        <section className="min-w-0 rounded-xl border border-border bg-surface">
          <div
            role="group"
            aria-label={t("traces.usage.groupBy")}
            className="flex flex-wrap gap-1 border-b border-border px-3 py-2"
          >
            {(["models", "providers"] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={grouping === option}
                onClick={() => setGrouping(option)}
                className={cn(
                  "app-button-ghost px-2 py-1.5 text-xs",
                  grouping === option && "bg-surface-active text-primary",
                )}
              >
                {t(`traces.usage.${option}`)}
              </button>
            ))}
          </div>
          <div className="max-h-[26rem] overflow-auto">
            <table className="w-full min-w-[38rem] text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-border bg-surface text-secondary">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">
                    {t("traces.provider")}
                  </th>
                  {grouping === "models" && (
                    <th scope="col" className="px-2 py-2 font-medium">
                      {t("traces.model")}
                    </th>
                  )}
                  <th scope="col" className="px-2 py-2 text-right font-medium">
                    {t("traces.sessions")}
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">
                    {t("traces.tokens")}
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">
                    {t("traces.tokenInput")}
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">
                    {t("traces.tokenOutput")}
                  </th>
                  <th scope="col" className="pl-2 pr-4 text-right font-medium">
                    {t("traces.usage.cacheRatio")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle tabular-nums">
                {groups.map((group) => (
                  <tr key={group.id}>
                    <td className="break-words px-4 py-2.5 text-secondary">
                      {group.provider ?? "—"}
                    </td>
                    {grouping === "models" && (
                      <td className="break-words px-2 py-2.5 text-secondary">
                        {group.model ?? "—"}
                      </td>
                    )}
                    <td
                      title={numbers.format(group.sessions)}
                      className="px-2 py-2.5 text-right"
                    >
                      {formatCompactCount(group.sessions, numbers)}
                    </td>
                    <td
                      title={numbers.format(group.tokens)}
                      className="px-2 py-2.5 text-right font-medium"
                    >
                      {formatCompactCount(group.tokens, numbers)}
                    </td>
                    <td
                      title={exactQuantity(group.input, group.splitSessions)}
                      className="px-2 py-2.5 text-right"
                    >
                      {quantity(group.input, group.splitSessions)}
                    </td>
                    <td
                      title={exactQuantity(group.output, group.splitSessions)}
                      className="px-2 py-2.5 text-right"
                    >
                      {quantity(group.output, group.splitSessions)}
                    </td>
                    <td className="pl-2 pr-4 text-right">
                      {ratio(group.cacheRead, group.cacheInput)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {highest.length > 0 && (
        <section className="rounded-xl border border-border bg-surface">
          <h2 className="border-b border-border px-4 py-3 text-sm font-semibold">
            {t("traces.usage.highest")}
          </h2>
          <ul className="divide-y divide-border-subtle">
            {highest.map(({ session, counts }) => {
              const title = session.title ?? t("traces.untitled");
              const model = sessionModelName(session);
              return (
                <li key={session.id}>
                  <button
                    type="button"
                    aria-pressed={selectedId === session.id}
                    onClick={(event) => open(session, event.currentTarget)}
                    className={cn(
                      "flex w-full items-start justify-between gap-3 px-4 py-2.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
                      selectedId === session.id
                        ? "bg-surface-active"
                        : "hover:bg-surface-hover",
                    )}
                  >
                    <span className="min-w-0">
                      <span
                        title={title}
                        className="block truncate text-sm text-primary"
                      >
                        {title}
                      </span>
                      {model && (
                        <span className="block truncate text-xs text-muted">
                          {model}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-right text-xs tabular-nums text-secondary">
                      <span
                        title={numbers.format(counts.tokens)}
                        className="block text-primary"
                      >
                        {formatCompactCount(counts.tokens, numbers)}{" "}
                        {t("traces.tokens")}
                      </span>
                      <span className="block text-muted">
                        {ratio(counts.tokens, total.tokens)}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </section>
  );
}
