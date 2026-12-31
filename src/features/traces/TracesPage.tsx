import { Laptop, RefreshCw, Search } from "lucide-react";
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
import {
  getCachedTraces,
  readTraces,
  type Agent,
  type Overview,
  type Session,
} from "./api";
import { agentColors } from "./chartColors";
import { agentNames, agents, ranges, summarizeTraces } from "./model";
import { ModelUsage } from "./ModelUsage";
import { SessionDetail } from "./SessionDetail";
import { SessionTable, type TokenSort } from "./SessionTable";
import { UsageBreakdownTable } from "./UsageBreakdownTable";
import { summarizeProjectUsage } from "./projectUsage";
import { UsageDiagnostics } from "./UsageDiagnostics";
import { UsageOverview } from "./UsageOverview";
import { analyzeUsage } from "./usageModel";
import { traceContext } from "./traceContext";
import { UsageShareButton } from "./UsageShareButton";
import { snapshotUsagePage, usageShareDays } from "./usageShareCapture";

const nextTokenSort: Record<TokenSort, TokenSort> = {
  none: "descending",
  descending: "ascending",
  ascending: "none",
};

const views = ["sessions", "providers", "models", "usage"] as const;
type View = (typeof views)[number];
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
  const [tokenSort, setTokenSort] = useState<TokenSort>("none");
  const [page, setPage] = useState(0);
  const [view, setView] = useState<View>("sessions");
  const [projectFolder, setProjectFolder] = useState<string | null>();
  const viewTabsId = useId();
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
  const sessionRows = useMemo(() => {
    if (tokenSort === "none") return summary.rows;
    const direction = tokenSort === "descending" ? -1 : 1;
    return [...summary.rows].sort(
      (a, b) => direction * (a.counts.tokens - b.counts.tokens),
    );
  }, [summary.rows, tokenSort]);
  const usage = useMemo(() => analyzeUsage(summary.rows), [summary.rows]);
  const projects = useMemo(
    () => summarizeProjectUsage(summary.rows),
    [summary.rows],
  );
  const selectedProject = projects.find(
    ({ folder }) => folder === projectFolder,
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
  const selectProject = (folder: string | null | undefined) => {
    if (folder !== selectedProject?.folder) resetSelection();
    setProjectFolder(folder);
    if (folder !== undefined) setView("usage");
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
          <UsageOverview
            trends={summary.trends}
            weeklyTokens={summary.weeklyTokens}
            periodToolErrors={summary.periodToolErrors}
            days={days}
            usage={usage.total}
            showCache={view !== "usage"}
            projects={projects}
            selectedProject={selectedProject}
            selectProject={selectProject}
          />
          <div className="min-w-0">
            <div className="trace-usage-tabs border-b border-border">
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
                "grid min-w-0 items-start gap-4 pt-3",
                selectedRow &&
                  "xl:grid-cols-[minmax(0,1fr)_minmax(19rem,27rem)]",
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
                        <UsageDiagnostics
                          rows={summary.rows}
                          dateRange={summary.dateRange}
                          loading={loading}
                          projects={projects}
                          analysis={usage}
                          project={selectedProject}
                          selectedId={selected?.id}
                          open={openSession}
                          onProjectChange={selectProject}
                        />
                      ) : (
                        <SessionTable
                          rows={sessionRows}
                          tokenSort={tokenSort}
                          onSort={() => {
                            setTokenSort(nextTokenSort[tokenSort]);
                            setPage(0);
                          }}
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
          </div>
        </>
      )}
    </main>
  );
}
