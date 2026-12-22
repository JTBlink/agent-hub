import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  ChevronRight,
  Layers,
  Search,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { useProcessRows } from "./useProcessRows";
import { formatPercent, processMemory } from "./format";
import type { ProcessRow, ProcessSort } from "./processRows";

export function ProcessTable({
  table,
  empty,
}: {
  table: ReturnType<typeof useProcessRows>;
  empty: boolean;
}) {
  const { t } = useTranslation();
  const {
    query,
    setQuery,
    group,
    setGroup,
    selected,
    sort,
    ascending,
    list,
    back,
    rows,
    select,
    changeSort,
    restore,
  } = table;
  const searchLabel = t("fleetMonitor.searchProcesses");
  return (
    <>
      <div className="fleet-process-search flex items-center gap-2">
        <label className="relative min-w-0 flex-1">
          <Search
            size={15}
            className="absolute left-2 top-1/2 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <input
            className="app-input w-full pl-8"
            type="search"
            aria-label={searchLabel}
            placeholder={searchLabel}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {selected === null && (
          <button
            type="button"
            className="app-button-secondary shrink-0"
            aria-pressed={group}
            title={t("fleetMonitor.processGroupHint")}
            onClick={() => setGroup(!group)}
          >
            <Layers size={14} aria-hidden="true" />
            {t("fleetMonitor.groupProcesses")}
          </button>
        )}
      </div>
      {selected !== null && (
        <button
          type="button"
          className="app-button-ghost self-start"
          ref={back}
          onClick={restore}
        >
          <ArrowLeft size={14} aria-hidden="true" />
          {t("fleetMonitor.processBack")}
        </button>
      )}
      <div className="fleet-process-list min-h-0 overflow-auto" ref={list}>
        <table className="w-full table-fixed text-left text-sm">
          <ProcessHeaders
            sort={sort}
            ascending={ascending}
            changeSort={changeSort}
          />
          <ProcessReadings rows={rows} sort={sort} select={select} />
        </table>
        {!rows.length && (
          <p role="status" className="p-4 text-center text-sm text-muted">
            {t(
              empty ? "fleetMonitor.processEmpty" : "fleetMonitor.noProcesses",
            )}
          </p>
        )}
      </div>
      <div className="fleet-process-legend text-xs text-muted">
        <span>{t("fleetMonitor.processScale")}</span>
        {rows.some((row) => row.count > 1) && (
          <span>{t("fleetMonitor.processGroupHint")}</span>
        )}
      </div>
    </>
  );
}

function ProcessValue({
  value,
  max,
  text,
  memory,
  active,
}: {
  value: number | null;
  max: number;
  text: string;
  memory?: boolean;
  active: boolean;
}) {
  return (
    <td className="text-right tabular-nums" data-active={active}>
      <span>{text}</span>
      {value !== null && (
        <span className="fleet-process-track" aria-hidden="true">
          <span
            className={memory ? "fleet-memory-fill" : ""}
            style={{ width: (max > 0 ? (100 * value) / max : 0) + "%" }}
          />
        </span>
      )}
    </td>
  );
}

function ProcessHeaders({
  sort,
  ascending,
  changeSort,
}: {
  sort: ProcessSort;
  ascending: boolean;
  changeSort: (key: ProcessSort) => void;
}) {
  const { t } = useTranslation();
  return (
    <thead className="sticky top-0 bg-surface text-xs text-muted">
      <tr>
        <th scope="col">{t("fleetMonitor.processName")}</th>
        {(["cpu_percent", "memory_bytes"] as const).map((key) => {
          const active = key === sort;
          const Icon = active ? (ascending ? ArrowUp : ArrowDown) : ArrowUpDown;
          return (
            <th
              key={key}
              scope="col"
              className="text-right"
              aria-sort={
                !active ? "none" : ascending ? "ascending" : "descending"
              }
            >
              <button
                type="button"
                onClick={() => changeSort(key)}
                className="app-button-ghost"
              >
                {key === "cpu_percent" ? "CPU" : t("fleetMonitor.memory")}
                <Icon
                  size={13}
                  className={active ? "text-accent" : ""}
                  aria-hidden="true"
                />
              </button>
            </th>
          );
        })}
      </tr>
    </thead>
  );
}

function ProcessReadings({
  rows,
  sort,
  select,
}: {
  rows: ProcessRow[];
  sort: ProcessSort;
  select: (name: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const percent = formatPercent(i18n.language);
  const maxCpu = Math.max(0, ...rows.map((row) => row.cpu_percent ?? 0));
  const maxMemory = Math.max(0, ...rows.map((row) => row.memory_bytes ?? 0));
  return (
    <tbody>
      {rows.map((row) => (
        <tr key={row.pid === null ? "group:" + row.name : row.pid}>
          <th scope="row" className="select-text">
            {row.pid === null ? (
              <button
                type="button"
                className="fleet-process-group"
                data-name={row.name}
                aria-label={t("fleetMonitor.processMembers", {
                  name: row.name,
                  count: row.count,
                })}
                onClick={() => select(row.name)}
              >
                <span className="break-all">{row.name}</span>
                <span className="inline-flex items-center gap-1 text-xs text-accent">
                  {t("fleetMonitor.processCount", { count: row.count })}
                  <ChevronRight size={12} aria-hidden="true" />
                </span>
              </button>
            ) : (
              <>
                <span className="block break-all">{row.name}</span>
                <span className="block text-xs font-normal tabular-nums text-muted">
                  PID {row.pid}
                </span>
              </>
            )}
          </th>
          <ProcessValue
            value={row.cpu_percent}
            max={maxCpu}
            text={percent(row.cpu_percent)}
            active={sort === "cpu_percent"}
          />
          <ProcessValue
            value={row.memory_bytes}
            max={maxMemory}
            text={processMemory(row.memory_bytes, i18n.language)}
            memory
            active={sort === "memory_bytes"}
          />
        </tr>
      ))}
    </tbody>
  );
}
