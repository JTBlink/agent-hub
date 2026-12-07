import { useTranslation } from "react-i18next";
import { formatCompactCount } from "../../lib/formatCompactCount";
import { agentNames } from "./model";
import type { UsageGroup } from "./usageModel";

export function UsageBreakdownTable({
  groups,
  by,
}: {
  groups: readonly UsageGroup[];
  by: "provider" | "model";
}) {
  const { t, i18n } = useTranslation();
  const numbers = new Intl.NumberFormat(i18n.language);
  const percent = new Intl.NumberFormat(i18n.language, {
    style: "percent",
    maximumFractionDigits: 1,
  });
  const quantity = (value: number, recorded: number) =>
    recorded ? formatCompactCount(value, numbers) : "—";
  const exact = (value: number, recorded: number) =>
    recorded ? numbers.format(value) : undefined;

  return (
    <section
      aria-label={t(
        by === "provider"
          ? "traces.usage.providers"
          : "traces.usage.modelDetails",
      )}
      className="min-w-0 rounded-xl border border-border bg-surface"
    >
      <div className="max-h-[26rem] overflow-auto rounded-t-xl">
        <table className="w-full min-w-[42rem] text-left text-xs">
          <thead className="sticky top-0 z-10 border-b border-border bg-surface text-secondary">
            <tr>
              <th scope="col" className="px-4 py-2.5 font-medium">
                {t("traces.provider")}
              </th>
              {by === "model" && (
                <th scope="col" className="px-2 py-2.5 font-medium">
                  {t("traces.model")}
                </th>
              )}
              {(
                [
                  "sessions",
                  "tokens",
                  "tokenInput",
                  "tokenOutput",
                  "usage.uncachedInput",
                  "usage.cacheRatio",
                ] as const
              ).map((key) => (
                <th
                  key={key}
                  scope="col"
                  className="px-2 py-2.5 text-right font-medium last:pr-4"
                >
                  {t(`traces.${key}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle tabular-nums">
            {groups.map((group) => {
              const uncached = Math.max(0, group.cacheInput - group.cacheRead);
              const customProvider = group.provider?.toLowerCase() === "custom";
              const provider = group.logAgent
                ? t("traces.usage.providerUnrecordedFrom", {
                    agent: agentNames[group.logAgent],
                  })
                : customProvider
                  ? t("traces.usage.providerCustom")
                  : group.provider;
              const amounts = [
                [group.sessions, 1],
                [group.tokens, 1],
                [group.input, group.splitSessions],
                [group.output, group.splitSessions],
                [uncached, group.cacheSessions],
              ] as const;
              return (
                <tr key={group.id}>
                  <td
                    className="break-words px-4 py-2.5 text-secondary"
                    title={
                      group.logAgent
                        ? t("traces.providerUnknown")
                        : (group.provider ?? undefined)
                    }
                  >
                    {provider}
                  </td>
                  {by === "model" && (
                    <td className="break-words px-2 py-2.5 text-secondary">
                      {group.model ?? t("traces.usage.families.unknown")}
                    </td>
                  )}
                  {amounts.map(([value, recorded], index) => (
                    <td
                      key={index}
                      title={exact(value, recorded)}
                      className="px-2 py-2.5 text-right"
                    >
                      {quantity(value, recorded)}
                    </td>
                  ))}
                  <td className="py-2.5 pl-2 pr-4 text-right">
                    {group.cacheInput > 0
                      ? percent.format(group.cacheRead / group.cacheInput)
                      : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="border-t border-border px-4 py-2 text-xs text-muted">
        {t("traces.usage.scope")}
      </p>
    </section>
  );
}
