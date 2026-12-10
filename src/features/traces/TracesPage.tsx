import {
  Coins,
  Laptop,
  MessagesSquare,
  PanelsTopLeft,
  RefreshCw,
  Search,
  Wrench,
} from "lucide-react";
import { formatCompactCount } from "../../lib/formatCompactCount";
import { flushSync } from "react-dom";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { HelpTooltip } from "../../components/HelpTooltip";
import { useAgentContextSource } from "../../hooks/useAgentSidebar";
import {
  SegmentedTabPanel,
  SegmentedTabs,
} from "../../components/SegmentedTabs";
import { cn } from "../../utils";
import { ActivityChart } from "./ActivityChart";
import {
  getCachedTraces,
  readTraces,
  type Agent,
  type Overview,
  type Session,
} from "./api";
import { agentColors } from "./chartColors";
import {
  agentNames,
  agents,
  ranges,
  summarizeTraces,
  traceMetricLabel,
  traceMetrics,
  type TraceMetric,
} from "./model";
import { ModelUsage } from "./ModelUsage";
import { SessionDetail } from "./SessionDetail";
import { SessionTable } from "./SessionTable";
import { UsageBreakdownTable } from "./UsageBreakdownTable";
import { ModelTokenChart, ProjectTokenPie, TokenDetails } from "./UsageCharts";
import { WeeklyTokenUsage } from "./WeeklyTokenUsage";
import { summarizeProjectUsage } from "./projectUsage";
import { UsageDiagnostics } from "./UsageDiagnostics";
import { analyzeUsage } from "./usageModel";
import { traceContext } from "./traceContext";
import { UsageShareButton } from "./UsageShareButton";
import { snapshotUsagePage, usageShareDays } from "./usageShareCapture";

const views = ["sessions", "providers", "models", "usage"] as const;
type View = (typeof views)[number];
const metricIcons = {
  tokens: { icon: Coins, color: "var(--color-chart-activity)" },
  sessions: { icon: PanelsTopLeft, color: agentColors.codex },
  messages: { icon: MessagesSquare, color: "var(--color-chart-model)" },
  toolCalls: { icon: Wrench, color: agentColors.claude },
};
let lastFilters: {
  days: (typeof ranges)[number];
  agent: Agent | "all";
  search: string;
} = { days: 30, agent: "all", search: "" };

export function TracesPage() {
  const { t, i18n } = useTranslation();
  const [days, setDays] = useState(lastFilters.days);
  const [agent, setAgent] = useState(lastFilters.agent);
  const [search, setSearch] = useState(lastFilters.search);
  const [page, setPage] = useState(0);
  const [view, setView] = useState<View>("sessions");
  const [metric, setMetric] = useState<TraceMetric>("tokens");
  const viewTabsId = useId();
  const trendId = useId();
  const [selected, setSelected] = useState<Session | null>(null);
  const selection = useRef<HTMLButtonElement | null>(null);
  const listSearch = useRef<HTMLInputElement>(null);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{
    revision: number;
    status: "partial" | "ready" | "failed";
    data?: Overview;
  }>(() => ({ revision: 0, status: "partial", data: getCachedTraces() }));
  const [now, setNow] = useState(Date.now);
  const loading = result.revision !== revision || result.status === "partial";

  useLayoutEffect(() => {
    lastFilters = { days, agent, search };
  }, [days, agent, search]);

  useEffect(() => {
    let current = true;
    let settled = false;
    const request = readTraces((data) => {
      if (current && !settled) setResult({ revision, status: "partial", data });
    });
    void request.result.then(
      (data) => {
        settled = true;
        if (current) setResult({ revision, status: "ready", data });
      },
      () => {
        settled = true;
        if (current) {
          setResult((previous) => ({
            revision,
            status: "failed",
            data: previous.data,
          }));
        }
      },
    );
    return () => {
      current = false;
      request.unsubscribe();
    };
  }, [revision]);

  useLayoutEffect(() => {
    if (!selected && selection.current) {
      const row = selection.current;
      selection.current = null;
      (row.isConnected ? row : listSearch.current)?.focus();
    }
  }, [selected]);

  const { data } = result;
  const logSource = t("traces.sessionLogSource");
  const summary = useMemo(
    () =>
      summarizeTraces(
        data?.sessions ?? [],
        days,
        agent,
        search,
        now,
        logSource,
      ),
    [data, days, agent, search, now, logSource],
  );
  const selectedRow =
    selected && summary.rows.find(({ session }) => session.id === selected.id);
  const numbers = new Intl.NumberFormat(i18n.language);
  const trend = summary.trends[metric];
  const usage = useMemo(() => analyzeUsage(summary.rows), [summary.rows]);
  const projects = useMemo(
    () => summarizeProjectUsage(summary.rows),
    [summary.rows],
  );
  const tabs = [
    { id: "sessions", label: t("traces.sessions") },
    {
      id: "providers",
      label: t("traces.usage.providers"),
      count: formatCompactCount(usage.providers.length, numbers),
    },
    {
      id: "models",
      label: t("traces.usage.models"),
      count: formatCompactCount(usage.models.length, numbers),
    },
    { id: "usage", label: t("traces.usage.title") },
  ] as const;
  useAgentContextSource(
    () =>
      data
        ? traceContext(
            {
              days,
              agent,
              search,
              view:
                tabs.find((tab) => tab.id === view)?.label ??
                t("traces.sessions"),
              summary,
              selected: selectedRow || undefined,
              historyNotice: loading
                ? t("traces.loadingMore")
                : result.status === "failed"
                  ? t("traces.loadError")
                  : data.skipped > 0
                    ? t("traces.skipped", { count: data.skipped })
                    : "",
            },
            i18n.language,
            t,
          )
        : null,
    { enabled: !!data },
  );

  const openSession = (session: Session, button: HTMLButtonElement) => {
    selection.current = button;
    setSelected(session);
  };
  const resetSelection = () => {
    selection.current = null;
    setPage(0);
    setSelected(null);
  };

  const getShareSnapshot = (page: HTMLElement) => {
    if (view === "usage" && days === usageShareDays) {
      return snapshotUsagePage(page);
    }
    flushSync(() => {
      setView("usage");
      setDays(usageShareDays);
    });
    try {
      return snapshotUsagePage(page);
    } finally {
      if (days !== usageShareDays) flushSync(() => setDays(days));
    }
  };

  const filterClass = (active: boolean) =>
    cn(
      "inline-flex min-h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
      active
        ? "border-accent-border bg-surface-active text-primary"
        : "border-transparent text-secondary hover:bg-surface-hover hover:text-primary",
    );

  return (
    <main className="trace-usage-layout mx-auto flex w-full min-w-0 max-w-[112rem] flex-col gap-4 px-1 py-2 sm:px-4 sm:py-4">
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {t("traces.title")}
          </h1>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-muted">
            <Laptop aria-hidden="true" className="h-4 w-4 shrink-0" />
            {t("traces.localSource")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {result.status === "ready" && data && data.skipped > 0 && (
            <HelpTooltip label={t("traces.historyStatus")}>
              {t("traces.skipped", { count: data.skipped })}
            </HelpTooltip>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              setNow(Date.now());
              setRevision((value) => value + 1);
            }}
            className="app-button-ghost inline-flex items-center gap-2 px-2.5 py-1.5 text-sm"
          >
            <RefreshCw
              aria-hidden="true"
              className={cn("h-4 w-4", loading && "motion-safe:animate-spin")}
            />
            {t("traces.refresh")}
          </button>
          <UsageShareButton
            disabled={!data || loading}
            getSnapshot={getShareSnapshot}
          />
        </div>
      </header>
      <div className="flex flex-wrap items-center gap-3 border-y border-border py-2.5">
        <div
          role="group"
          aria-label={t("traces.dateRange")}
          className="flex flex-wrap gap-0.5"
        >
          {ranges.map((range) => (
            <button
              key={range}
              type="button"
              className={filterClass(days === range)}
              aria-pressed={days === range}
              onClick={() => {
                setDays(range);
                resetSelection();
              }}
            >
              {range === 365
                ? t("traces.year")
                : t("traces.days", { count: range })}
            </button>
          ))}
        </div>
        <div
          role="group"
          aria-label={t("traces.agentFilter")}
          className="flex flex-wrap gap-0.5"
        >
          <button
            type="button"
            className={filterClass(agent === "all")}
            aria-pressed={agent === "all"}
            onClick={() => {
              setAgent("all");
              resetSelection();
            }}
          >
            {t("traces.allAgents")}
          </button>
          {agents.map((value) => (
            <button
              key={value}
              type="button"
              className={filterClass(agent === value)}
              aria-pressed={agent === value}
              onClick={() => {
                setAgent(value);
                resetSelection();
              }}
            >
              <span
                aria-hidden="true"
                className="size-2 rounded-sm"
                style={{ backgroundColor: agentColors[value] }}
              />
              {agentNames[value]}
            </button>
          ))}
        </div>
        <label className="flex min-w-[min(100%,16rem)] flex-1 items-center gap-2 rounded-lg border border-border bg-surface px-2.5 focus-within:border-accent">
          <Search aria-hidden="true" className="h-4 w-4 shrink-0 text-muted" />
          <input
            ref={listSearch}
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              resetSelection();
            }}
            aria-label={t("traces.search")}
            placeholder={t("traces.search")}
            className="min-h-8 w-full min-w-0 bg-transparent text-sm text-primary outline-none placeholder:text-muted"
          />
        </label>
      </div>
      {loading && (
        <p role="status" className="text-sm text-muted">
          {t(data ? "traces.loadingMore" : "traces.loading")}
        </p>
      )}
      {!loading && result.status === "failed" && (
        <p role="alert" className="text-sm text-danger">
          {t("traces.loadError")}
        </p>
      )}
      {data && (
        <>
          <div className="overflow-hidden rounded-xl border border-border bg-surface">
            <div
              role="group"
              aria-label={t("traces.chartMetrics")}
              className="trace-usage-metrics grid gap-px bg-border"
            >
              {traceMetrics.map((key) => {
                const value = summary.trends[key].total;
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
                    {key === "toolCalls" && summary.periodToolErrors > 0 && (
                      <span
                        className="mt-0.5 text-xs text-danger"
                        title={t("traces.toolFailuresHint")}
                      >
                        {t("traces.errors", {
                          count: summary.periodToolErrors,
                          value: formatCompactCount(
                            summary.periodToolErrors,
                            numbers,
                          ),
                        })}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <TokenDetails usage={usage.total} />
            <div className="trace-usage-overview grid min-w-0">
              <div id={trendId} className="min-w-0">
                <ActivityChart
                  key={`${metric}:${days}`}
                  metric={metric}
                  periods={trend.periods}
                  total={trend.total}
                  weekly={days === 365}
                />
              </div>
              <ProjectTokenPie projects={projects} />
            </div>
          </div>
          <div className="border-b border-border pb-2">
            <SegmentedTabs
              id={viewTabsId}
              label={t("traces.usage.views")}
              tabs={tabs}
              selected={view}
              onSelect={setView}
            />
          </div>
          <div
            className={cn(
              "grid min-w-0 items-start gap-4",
              selectedRow && "xl:grid-cols-[minmax(0,1fr)_minmax(19rem,27rem)]",
            )}
          >
            <div className="min-w-0">
              {views.map((tab) => (
                <SegmentedTabPanel
                  key={tab}
                  id={viewTabsId}
                  tab={tab}
                  active={view === tab}
                >
                  {view === tab &&
                    (summary.rows.length === 0 ? (
                      !loading && (
                        <p
                          role="status"
                          className="rounded-xl border border-border bg-surface p-5 text-sm text-muted"
                        >
                          {t(
                            data.has_history
                              ? "traces.noMatches"
                              : "traces.empty",
                          )}
                        </p>
                      )
                    ) : tab === "providers" ? (
                      <UsageBreakdownTable
                        groups={usage.providers}
                        by="provider"
                      />
                    ) : tab === "models" ? (
                      <ModelUsage analysis={usage} rows={summary.rows} />
                    ) : tab === "usage" ? (
                      <div className="space-y-4">
                        <div className="trace-usage-insights grid gap-3">
                          <WeeklyTokenUsage periods={summary.weeklyTokens} />
                          <ModelTokenChart analysis={usage} />
                        </div>
                        <UsageDiagnostics
                          rows={summary.rows}
                          projects={projects}
                          analysis={usage}
                          selectedId={selected?.id}
                          open={openSession}
                          onProjectChange={() => {
                            selection.current = null;
                            setSelected(null);
                          }}
                        />
                      </div>
                    ) : (
                      <SessionTable
                        rows={summary.rows}
                        page={page}
                        onPage={setPage}
                        selectedId={selected?.id}
                        open={openSession}
                      />
                    ))}
                </SegmentedTabPanel>
              ))}
            </div>
            {selectedRow && (
              <SessionDetail
                key={selectedRow.session.id}
                row={selectedRow}
                close={() => setSelected(null)}
              />
            )}
          </div>
        </>
      )}
    </main>
  );
}
