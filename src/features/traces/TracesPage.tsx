import { Laptop, RefreshCw, Search } from "lucide-react";
import { formatCompactCount } from "../../lib/formatCompactCount";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { HelpTooltip } from "../../components/HelpTooltip";
import { cn } from "../../utils";
import { ActivityChart } from "./ActivityChart";
import { readTraces, type Agent, type Overview, type Session } from "./api";
import {
  agentColors,
  agentNames,
  agents,
  ranges,
  summarizeTraces,
} from "./model";
import { SessionDetail } from "./SessionDetail";
import { SessionTable } from "./SessionTable";
import { UsageDiagnostics } from "./UsageDiagnostics";

export function TracesPage() {
  const { t, i18n } = useTranslation();
  const [days, setDays] = useState<(typeof ranges)[number]>(30);
  const [agent, setAgent] = useState<Agent | "all">("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [view, setView] = useState<"sessions" | "usage">("sessions");
  const [selected, setSelected] = useState<Session | null>(null);
  const selection = useRef<HTMLButtonElement | null>(null);
  const listSearch = useRef<HTMLInputElement>(null);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{
    revision: number;
    status: "partial" | "ready" | "failed";
    data?: Overview;
  }>();
  const [now, setNow] = useState(Date.now);
  const loading = result?.revision !== revision || result.status === "partial";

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
            data: previous?.data,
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

  const data = result?.data;
  const summary = useMemo(
    () => summarizeTraces(data?.sessions ?? [], days, agent, search, now),
    [data, days, agent, search, now],
  );
  const numbers = new Intl.NumberFormat(i18n.language);
  const metrics = [
    { key: "sessions", value: summary.rows.length },
    { key: "messages", value: summary.totals.messages },
    { key: "toolCalls", value: summary.totals.tools },
    { key: "tokens", value: summary.totals.tokens },
  ] as const;

  const openSession = (session: Session, button: HTMLButtonElement) => {
    selection.current = button;
    setSelected(session);
  };

  const filterClass = (active: boolean) =>
    cn(
      "inline-flex min-h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
      active
        ? "border-accent-border bg-surface-active text-primary"
        : "border-transparent text-secondary hover:bg-surface-hover hover:text-primary",
    );

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-[112rem] flex-col gap-4 px-1 py-2 sm:px-4 sm:py-4">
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
          {result?.status === "ready" && data && data.skipped > 0 && (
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
                setPage(0);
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
              setPage(0);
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
                setPage(0);
              }}
            >
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-sm ${agentColors[value]}`}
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
              setPage(0);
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
      {!loading && result?.status === "failed" && (
        <p role="alert" className="text-sm text-danger">
          {t("traces.loadError")}
        </p>
      )}
      {data && (
        <>
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border lg:grid-cols-4">
            {metrics.map(({ key, value }) => (
              <div key={key} className="min-w-0 bg-surface px-4 py-3 sm:px-5">
                <dt className="text-xs font-medium text-secondary">
                  {t(`traces.${key}`)}
                </dt>
                <dd
                  title={numbers.format(value)}
                  className="mt-1 text-2xl font-semibold tabular-nums"
                >
                  {formatCompactCount(value, numbers)}
                </dd>
                {key === "toolCalls" && summary.totals.errors > 0 && (
                  <dd
                    className="mt-0.5 text-xs text-danger"
                    title={t("traces.toolFailuresHint")}
                  >
                    {t("traces.errors", {
                      count: summary.totals.errors,
                      value: formatCompactCount(summary.totals.errors, numbers),
                    })}
                  </dd>
                )}
              </div>
            ))}
          </dl>
          <ActivityChart
            key={days}
            periods={summary.periods}
            messageCount={summary.chartMessages}
            weekly={days === 365}
          />
          <div
            role="group"
            aria-label={t("traces.usage.views")}
            className="flex gap-1 border-b border-border pb-2"
          >
            <button
              type="button"
              aria-pressed={view === "sessions"}
              className={filterClass(view === "sessions")}
              onClick={() => setView("sessions")}
            >
              {t("traces.sessions")}
            </button>
            <button
              type="button"
              aria-pressed={view === "usage"}
              className={filterClass(view === "usage")}
              onClick={() => setView("usage")}
            >
              {t("traces.usage.title")}
            </button>
          </div>
          <div
            className={cn(
              "grid min-w-0 items-start gap-4",
              selected && "xl:grid-cols-[minmax(0,1fr)_minmax(19rem,27rem)]",
            )}
          >
            {view === "usage" && summary.rows.length ? (
              <UsageDiagnostics
                rows={summary.rows}
                selectedId={selected?.id}
                open={openSession}
              />
            ) : summary.rows.length ? (
              <SessionTable
                rows={summary.rows}
                page={page}
                onPage={setPage}
                selectedId={selected?.id}
                open={openSession}
              />
            ) : !loading ? (
              <p
                role="status"
                className="rounded-xl border border-border bg-surface p-5 text-sm text-muted"
              >
                {t(data.has_history ? "traces.noMatches" : "traces.empty")}
              </p>
            ) : null}
            {selected && (
              <SessionDetail
                key={selected.id}
                session={
                  data.sessions.find(({ id }) => id === selected.id) ?? selected
                }
                close={() => setSelected(null)}
              />
            )}
          </div>
        </>
      )}
    </main>
  );
}
