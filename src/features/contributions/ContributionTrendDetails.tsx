import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AppDialog } from "../../components/AppDialog";
import {
  byAuthor,
  byRepository,
  dayMs,
  timeZone,
  type Entry,
  type Metric,
  type RepositoryShare,
  type Totals,
} from "./report";

function rankByMetric<T extends Totals>(
  rows: T[],
  metric: "changed" | "count",
) {
  return rows
    .filter((row) => row[metric] > 0)
    .sort((a, b) => b[metric] - a[metric]);
}

type BreakdownScale = {
  metric: "changed" | "count";
  maximum: number;
  format: (value: number) => string;
};

function BreakdownBar({
  name,
  subtitle,
  row,
  scale: { metric, maximum, format },
}: {
  name: string;
  subtitle?: string;
  row: Totals;
  scale: BreakdownScale;
}) {
  const { t } = useTranslation();
  const lines = metric === "changed";
  return (
    <span className="block min-w-0">
      <span className="flex items-baseline justify-between gap-3 text-sm">
        <span className="min-w-0 font-medium [overflow-wrap:anywhere]">
          {name}
        </span>
        <strong className="shrink-0 tabular-nums">{format(row[metric])}</strong>
      </span>
      {(subtitle || lines) && (
        <span className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-secondary">
          {subtitle && (
            <span className="min-w-0 [overflow-wrap:anywhere]">{subtitle}</span>
          )}
          {lines && (
            <span className="ms-auto flex flex-wrap justify-end gap-x-2 tabular-nums">
              <span className="text-success">
                <span className="sr-only">{t("contributions.additions")} </span>
                +{format(row.additions)}
              </span>
              <span className="text-danger">
                <span className="sr-only">{t("contributions.deletions")} </span>
                −{format(row.deletions)}
              </span>
            </span>
          )}
        </span>
      )}
      <span
        aria-hidden="true"
        className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-surface-active"
      >
        <span
          className={lines ? "bg-success" : "bg-accent"}
          style={{
            width: `${((lines ? row.additions : row.count) / maximum) * 100}%`,
          }}
        />
        {lines && (
          <span
            className="bg-danger"
            style={{ width: `${(row.deletions / maximum) * 100}%` }}
          />
        )}
      </span>
    </span>
  );
}

function RepositoryAuthors({
  entries,
  scale,
}: {
  entries: Entry[];
  scale: BreakdownScale;
}) {
  const { t } = useTranslation();
  const authors = rankByMetric(byAuthor(entries), scale.metric);
  return (
    <div className="border-t border-border-subtle bg-bg-secondary px-3 pb-3 pt-2">
      <h3 className="mb-2 text-xs font-semibold text-secondary">
        {t("contributions.byAuthor")}
      </h3>
      <ol className="space-y-3" role="list">
        {authors.map((row) => (
          <li key={row.key}>
            <BreakdownBar
              name={row.author.name}
              subtitle={row.author.login ? `@${row.author.login}` : undefined}
              row={row}
              scale={{ ...scale, maximum: authors[0][scale.metric] }}
            />
          </li>
        ))}
      </ol>
    </div>
  );
}

export function ContributionTrendDetails({
  from,
  to,
  entries,
  metric,
  total,
  metricLabel,
  onClose,
}: {
  from: number;
  to: number;
  entries: Entry[];
  metric: Metric;
  total: number;
  metricLabel: string;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const format = new Intl.NumberFormat(i18n.language).format;
  const date = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: "long",
    timeZone,
  }).formatRange(from, to - dayMs);
  const metricKey = metric === "lines" ? "changed" : "count";
  const repositories = rankByMetric(byRepository(entries), metricKey);
  const scale: BreakdownScale = {
    metric: metricKey,
    maximum: repositories[0]?.[metricKey] ?? 0,
    format,
  };

  return (
    <AppDialog title={t("contributions.trendDetails")} onClose={onClose}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
        <span className="text-secondary">{date}</span>
        <span className="tabular-nums">
          {metricLabel} <strong>{format(total)}</strong>
        </span>
      </div>
      {repositories.length ? (
        <RepositoryList
          repositories={repositories}
          entries={entries}
          scale={scale}
        />
      ) : (
        <p className="rounded-md bg-bg-secondary p-3 text-center text-sm text-muted">
          {t("contributions.emptyTrendDetails")}
        </p>
      )}
    </AppDialog>
  );
}

function RepositoryList({
  repositories,
  entries,
  scale,
}: {
  repositories: RepositoryShare[];
  entries: Entry[];
  scale: BreakdownScale;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const panelId = useId();

  return (
    <ol className="space-y-2" role="list">
      {repositories.map((row, index) => {
        const open = expanded === row.key;
        const id = `${panelId}-${index}`;
        return (
          <li key={row.key} className="rounded-lg border border-border-subtle">
            <button
              type="button"
              aria-expanded={open}
              aria-controls={id}
              className="grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg p-3 text-start hover:bg-surface-hover focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-accent"
              onClick={() => setExpanded(open ? null : row.key)}
            >
              <BreakdownBar
                name={row.name}
                subtitle={row.host}
                row={row}
                scale={scale}
              />
              <ChevronDown
                aria-hidden="true"
                size={16}
                className={
                  open ? "rotate-180 text-secondary" : "text-secondary"
                }
              />
            </button>
            <div id={id} hidden={!open}>
              {open && (
                <RepositoryAuthors
                  entries={entries.filter((entry) => entry.key === row.key)}
                  scale={scale}
                />
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
