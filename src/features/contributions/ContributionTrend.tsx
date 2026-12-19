import {
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { SingleChoiceGroup } from "../../components/SingleChoiceGroup";
import { ContributionTrendDetails } from "./ContributionTrendDetails";
import { trendHint } from "./metrics";
import {
  dayMs,
  summarize,
  timeZone,
  type Metric,
  type ReportView,
} from "./report";

function trendBuckets(data: ReportView, metric: Metric) {
  const days = (data.end - data.start) / dayMs;
  const interval = (days > 31 ? 7 : 1) * dayMs;
  const buckets: ReportView["entries"][] = Array.from(
    { length: Math.ceil((data.end - data.start) / interval) },
    () => [],
  );
  for (const entry of data.entries) {
    const index = Math.floor((Date.parse(entry.date) - data.start) / interval);
    buckets[index]?.push(entry);
  }
  return buckets.map((entries, index) => {
    const from = data.start + index * interval;
    const to = Math.min(from + interval, data.end);
    const totals = summarize(entries);
    const first = metric === "commits" ? totals.count : totals.additions;
    const second = metric === "commits" ? 0 : totals.deletions;
    return { from, to, entries, first, second, total: first + second };
  });
}

const axisTicks = [4, 3, 2, 1, 0];

function tickStep(peak: number) {
  const step = Math.max(1, peak / axisTicks[0]);
  const magnitude = 10 ** Math.floor(Math.log10(step));
  const rounded = [1, 2, 2.5, 4, 5, 6, 8, 10].find(
    (factor) => factor * magnitude >= step,
  );
  return Math.ceil((rounded ?? 10) * magnitude);
}

type TrendProps = {
  data: ReportView;
  metric: Metric;
  format: (value: number) => string;
};

export function ContributionTrend({
  data,
  metric,
  onMetric,
  format,
}: TrendProps & { onMetric: (value: Metric) => void }) {
  const { t } = useTranslation();
  const hint = trendHint(data);
  const options = [
    { value: "commits" as const, label: t("contributions.codeCommits") },
    { value: "lines" as const, label: t("contributions.changed") },
  ];
  return (
    <section className="app-panel p-3" aria-label={t("contributions.trend")}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{t("contributions.trend")}</h2>
        <SingleChoiceGroup
          label={t("contributions.trend")}
          value={metric}
          onChange={onMetric}
          options={options}
        />
      </header>
      {hint ? (
        <p className="my-8 text-center text-xs text-muted">{t(hint)}</p>
      ) : (
        <TrendChart
          key={`${data.start}:${data.end}:${metric}`}
          data={data}
          metric={metric}
          format={format}
        />
      )}
    </section>
  );
}

type TrendBucket = ReturnType<typeof trendBuckets>[number];

function useTrendNavigation(length: number, onSelect: (index: number) => void) {
  const [hovered, setHovered] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const [tabStop, setTabStop] = useState(0);
  const bars = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      setHovered(null);
      setFocused(null);
      return;
    }
    const destinations: Record<string, number> = {
      ArrowLeft: tabStop - 1,
      ArrowRight: tabStop + 1,
      Home: 0,
      End: length - 1,
    };
    const next = destinations[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setHovered(null);
    const index = Math.max(0, Math.min(next, length - 1));
    bars.current[index]?.focus();
    setFocused(index);
  }

  function barProps(index: number) {
    return {
      ref: (element: HTMLButtonElement | null) => {
        bars.current[index] = element;
      },
      tabIndex: tabStop === index ? 0 : -1,
      onPointerEnter: () => setHovered(index),
      onFocus: () => {
        setTabStop(index);
        setFocused(index);
      },
      onBlur: () => setFocused(null),
      onClick: (event: MouseEvent<HTMLButtonElement>) => {
        event.currentTarget.focus();
        setHovered(null);
        onSelect(index);
      },
    };
  }

  return {
    active: hovered ?? focused,
    onPointerLeave: () => setHovered(null),
    onKeyDown,
    barProps,
  };
}

function TrendChart({ data, metric, format }: TrendProps) {
  const { t, i18n } = useTranslation();
  const [selected, setSelected] = useState<number | null>(null);
  const buckets = useMemo(() => trendBuckets(data, metric), [data, metric]);
  const step = tickStep(Math.max(...buckets.map(({ total }) => total)));

  const axisDates = new Intl.DateTimeFormat(i18n.language, {
    month: "numeric",
    day: "numeric",
    timeZone,
  });
  const totalLabel = t(
    metric === "lines" ? "contributions.changed" : "contributions.codeCommits",
  );
  const segments = [t("contributions.additions"), t("contributions.deletions")];

  const detail = selected === null ? null : buckets[selected];
  const columns = `repeat(${buckets.length}, minmax(0, 1fr))`;

  return (
    <div className="contribution-chart" data-metric={metric}>
      <div className="contribution-chart-axis" aria-hidden="true">
        {axisTicks.map((tick) => (
          <span key={tick}>{format(tick * step)}</span>
        ))}
      </div>

      <TrendPlot
        buckets={buckets}
        maximum={step * axisTicks[0]}
        columns={columns}
        lines={metric === "lines"}
        totalLabel={totalLabel}
        segments={segments}
        format={format}
        showTooltip={!detail}
        onSelect={setSelected}
      />
      <div
        className="contribution-chart-dates"
        aria-hidden="true"
        style={{ gridTemplateColumns: columns }}
      >
        <TrendDates
          buckets={buckets}
          format={(date) => axisDates.format(date)}
        />
      </div>
      {metric === "lines" && (
        <div className="contribution-chart-legend">
          <span>
            <i className="contribution-chart-additions" />
            {segments[0]}
          </span>
          <span>
            <i className="contribution-chart-removals" />
            {segments[1]}
          </span>
        </div>
      )}
      {detail && (
        <ContributionTrendDetails
          from={detail.from}
          to={detail.to}
          entries={detail.entries}
          metric={metric}
          total={detail.total}
          metricLabel={totalLabel}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}

type PlotLabels = {
  lines: boolean;
  totalLabel: string;
  segments: string[];
  format: TrendProps["format"];
};

function TrendPlot({
  buckets,
  maximum,
  columns,
  showTooltip,
  onSelect,
  ...labels
}: PlotLabels & {
  buckets: TrendBucket[];
  maximum: number;
  columns: string;
  showTooltip: boolean;
  onSelect: (index: number) => void;
}) {
  const { i18n } = useTranslation();
  const navigation = useTrendNavigation(buckets.length, onSelect);
  const activeIndex = showTooltip ? navigation.active : null;
  const { totalLabel, segments, lines } = labels;
  const numbers = new Intl.NumberFormat(i18n.language);
  const dates = new Intl.DateTimeFormat(i18n.language, {
    month: "short",
    day: "numeric",
    timeZone,
  });
  const values = buckets.map((bucket) => ({
    ...bucket,
    date: dates.formatRange(bucket.from, bucket.to - dayMs),
  }));

  return (
    <div
      className="contribution-chart-plot"
      style={{ gridTemplateColumns: columns }}
      onPointerLeave={navigation.onPointerLeave}
      onKeyDown={navigation.onKeyDown}
    >
      {values.map(({ from, date, first, second, total }, index) => (
        <button
          key={from}
          type="button"
          {...navigation.barProps(index)}
          className="contribution-chart-bar"
          data-active={activeIndex === index || undefined}
          aria-haspopup="dialog"
          aria-label={[
            date,
            `${totalLabel} ${numbers.format(total)}`,
            ...(lines
              ? [
                  `${segments[0]} ${numbers.format(first)}`,
                  `${segments[1]} ${numbers.format(second)}`,
                ]
              : []),
          ].join(" · ")}
        >
          {total > 0 && (
            <TrendStack
              first={first}
              second={second}
              height={total / maximum}
            />
          )}
        </button>
      ))}

      {activeIndex !== null && (
        <TrendTooltip
          {...labels}
          active={values[activeIndex]}
          center={(activeIndex + 0.5) / buckets.length}
        />
      )}
    </div>
  );
}

function TrendStack({
  first,
  second,
  height,
}: {
  first: number;
  second: number;
  height: number;
}) {
  return (
    <span
      aria-hidden="true"
      className="contribution-chart-stack"
      style={{ height: `${height * 100}%` }}
    >
      <span
        className="contribution-chart-removals"
        style={{ flexGrow: second }}
      />
      <span
        className="contribution-chart-additions"
        style={{ flexGrow: first }}
      />
    </span>
  );
}

function TrendTooltip({
  active,
  center,
  totalLabel,
  segments,
  lines,
  format,
}: PlotLabels & {
  active: TrendBucket & { date: string };
  center: number;
}) {
  const { t } = useTranslation();
  const tooltipOffset =
    center <= 0.5 ? "+ 10px" : "- var(--tooltip-width) - 10px";

  return (
    <div
      className="contribution-chart-tooltip"
      role="tooltip"
      style={{
        left: `clamp(0px, calc(${center * 100}% ${tooltipOffset}), calc(100% - var(--tooltip-width)))`,
      }}
    >
      <span className="contribution-chart-tooltip-date">{active.date}</span>
      <div className="contribution-chart-tooltip-total">
        <span>{totalLabel}</span>
        <strong>{format(active.total)}</strong>
      </div>
      {lines && (
        <div className="contribution-chart-tooltip-breakdown">
          <span className="text-success">
            {segments[0]} +{format(active.first)}
          </span>
          <span className="text-danger">
            {segments[1]} −{format(active.second)}
          </span>
        </div>
      )}
      <p className="mt-1 text-muted">{t("contributions.trendDetailsAction")}</p>
    </div>
  );
}

function TrendDates({
  buckets,
  format,
}: {
  buckets: TrendBucket[];
  format: (date: number) => string;
}) {
  const last = buckets.length - 1;
  const primary = new Set([0, Math.round(last / 2), last]);
  const indices = [
    ...new Set([...primary, Math.round(last / 4), Math.round((3 * last) / 4)]),
  ].sort((left, right) => left - right);
  return indices.map((index) => (
    <span
      key={index}
      data-secondary={!primary.has(index) || undefined}
      data-edge={index === 0 ? "start" : index === last ? "end" : undefined}
      style={{ gridColumn: index + 1 }}
    >
      {format(buckets[index].from)}
    </span>
  ));
}
