import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { RepositoryShare } from "./report";

export type DistributionMetric =
  | "effective"
  | "allFiles"
  | "changed"
  | "count"
  | "merged"
  | "tests"
  | "vendor";
const colors = [
  "var(--color-chart-activity)",
  "var(--color-chart-codex)",
  "var(--color-chart-model)",
  "var(--color-chart-claude)",
  "var(--color-chart-reference)",
];
const perimeter = 2 * Math.PI * 40;
const basename = (name: string) => name.split("/").at(-1);

function distribution(
  ranked: RepositoryShare[],
  metric: DistributionMetric,
  language: string,
  remaining: (count: number) => string,
) {
  const positive = ranked.filter((row) => row[metric] > 0);
  const total = positive.reduce((sum, row) => sum + row[metric], 0);

  const percent = new Intl.NumberFormat(language, {
    style: "percent",
    maximumFractionDigits: 1,
  }).format;
  const slices = positive.slice(0, colors.length).map((row, index) => {
    const group =
      index === colors.length - 1 && positive.length > colors.length
        ? positive.slice(index)
        : [row];
    const name = basename(row.name);
    const duplicate = positive.some(
      (other) => other.key !== row.key && basename(other.name) === name,
    );
    const value = group.reduce((sum, item) => sum + item[metric], 0);
    const preceding = positive
      .slice(0, index)
      .reduce((sum, item) => sum + item[metric], 0);
    return {
      start: perimeter * (preceding / total),
      length: perimeter * (value / total),
      key: row.key,
      color: colors[index],
      value,
      name:
        group.length > 1
          ? remaining(group.length)
          : duplicate
            ? row.name
            : name,
      title: group.map((item) => item.name).join("\n"),
      share:
        value / total < 0.001
          ? "<" + percent(0.001)
          : value < total && value / total > 0.999
            ? ">" + percent(0.999)
            : percent(value / total),
    };
  });
  return { total, slices };
}

/** The full table stays available even when the legend combines the tail. */
export function RepositoryDistribution({
  ranked,
  metric,
  label,
  format,
}: {
  ranked: RepositoryShare[];
  metric: DistributionMetric;
  label: string;
  format: (value: number) => string;
}) {
  const { t, i18n } = useTranslation();
  const [highlight, setHighlight] = useState<string>();
  const exact = new Intl.NumberFormat(i18n.language).format;
  const { total, slices } = distribution(
    ranked,
    metric,
    i18n.language,
    (count) => t("contributions.remainingRepositories", { count }),
  );
  if (!total) return null;
  const active = slices.find((item) => item.key === highlight);
  return (
    <figure className="contribution-distribution" aria-label={label}>
      <div
        className="relative grid place-items-center"
        aria-hidden="true"
        onMouseLeave={() => setHighlight(undefined)}
      >
        <svg viewBox="0 0 100 100" className="w-full -rotate-90" fill="none">
          {slices.map((item) => (
            <circle
              key={item.key}
              cx="50"
              cy="50"
              r="40"
              stroke={item.color}
              strokeWidth={active === item ? 16 : 13}
              opacity={active && active !== item ? 0.4 : 1}
              strokeDasharray={`${item.length} ${perimeter - item.length}`}
              strokeDashoffset={-item.start}
              onMouseEnter={() => setHighlight(item.key)}
            />
          ))}
        </svg>
        <div className="pointer-events-none absolute text-center tabular-nums">
          <strong className="block text-sm font-semibold">
            {format(active?.value ?? total)}
          </strong>
          <span className="text-xs text-muted">
            {active?.share ?? t("contributions.distributionTotal")}
          </span>
        </div>
      </div>
      <ul className="min-w-0 text-xs tabular-nums">
        {slices.map((item) => (
          <li
            key={item.key}
            title={`${item.title} · ${exact(item.value)} · ${item.share}`}
            className="flex min-w-0 items-center gap-2 rounded px-1.5 py-1 focus-visible:outline-accent"
            data-highlighted={active === item || undefined}
            tabIndex={0}
            onFocus={() => setHighlight(item.key)}
            onBlur={() => setHighlight(undefined)}
            onMouseEnter={() => setHighlight(item.key)}
            onMouseLeave={() => setHighlight(undefined)}
          >
            <span
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: item.color }}
            />
            <span className="min-w-0 flex-1 truncate">{item.name}</span>
            <span className="text-secondary">{format(item.value)}</span>
            <strong className="w-[4.5em] text-right font-medium">
              {item.share}
            </strong>
          </li>
        ))}
      </ul>
    </figure>
  );
}
