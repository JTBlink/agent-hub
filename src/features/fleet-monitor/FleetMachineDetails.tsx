import { useEffect, useState } from "react";
import { X, ExternalLink } from "lucide-react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { getErrorMessage } from "../../lib/error";
import { diskCapacity } from "../../lib/systemLoad";
import {
  fleetMonitorProcesses,
  type FleetMachine,
  type FleetProcess,
} from "./api";
import { formatPercent, machineName, processMemory } from "./format";
import { MetricTrend } from "./MetricTrend";
import { metricKeys, type MetricKey, type MetricThresholds } from "./timeline";

export function FleetMachineDetails({
  machine,
  source,
  close,
  metrics,
  connection,
  sampling,
  thresholds,
}: {
  machine: FleetMachine;
  source: string;
  close: () => void;
  metrics: Record<MetricKey, string>;
  connection: string;
  sampling: string;
  thresholds: MetricThresholds;
}) {
  const { t, i18n } = useTranslation();
  const [metric, setMetric] = useState<MetricKey>("cpu_percent");
  const [range, setRange] = useState(30);
  const percent = formatPercent(i18n.language);
  const name = machineName(machine, t("fleetMonitor.local", "This machine"));
  const title = t("fleetMonitor.machineDetails", "Details for {{machine}}", {
    machine: name,
  });
  const last = machine.sample?.at ?? machine.history.at(-1)?.at;
  const platform = [machine.os, machine.arch].filter(Boolean).join(" · ");
  const applicationUrl = new URLSearchParams({ machine: machine.id, source });
  const memoryPressure = machine.sample?.memory_pressure;
  const pressureLabels = {
    normal: t("fleetMonitor.memoryPressureNormal", "Memory pressure normal"),
    warning: t(
      "fleetMonitor.memoryPressureWarning",
      "Memory pressure elevated",
    ),
    critical: t(
      "fleetMonitor.memoryPressureCritical",
      "Memory pressure critical",
    ),
  };
  const currentTime = Math.max(
    machine.observed_at,
    machine.history.at(-1)?.at ?? 0,
    machine.sample?.at ?? 0,
  );
  const capacities = {
    cpu_percent: [],
    memory_percent: [
      machine.sample?.memory_used_bytes,
      machine.sample?.memory_total_bytes,
    ],
    disk_percent: [
      machine.sample?.disk_used_bytes,
      machine.sample?.disk_total_bytes,
    ],
  };

  return (
    <aside
      className="rounded-md border border-border-subtle bg-surface p-3"
      aria-label={title}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="break-words text-base font-semibold text-primary">
            {name}
          </h2>
          <p className="mt-1 text-xs text-muted">
            {[connection, sampling, platform].filter(Boolean).join(" · ")}
          </p>
        </div>
        <button
          type="button"
          className="app-button-ghost"
          aria-label={t("common.close", "Close")}
          onClick={close}
        >
          <X size={15} aria-hidden="true" />
        </button>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <Link
          to={`/applications?${applicationUrl}`}
          className="app-button-secondary"
        >
          <ExternalLink size={14} aria-hidden="true" />
          {t("fleetMonitor.viewApplications", "Open application management")}
        </Link>
        {last !== undefined && (
          <time
            dateTime={new Date(last).toISOString()}
            className="text-xs tabular-nums text-muted"
          >
            {t("fleetMonitor.lastSample", "Last sample")}{" "}
            {new Date(last).toLocaleString(i18n.language)}
          </time>
        )}
      </div>
      <div
        role="group"
        aria-label={t("fleetMonitor.metrics", "Metrics")}
        className="mt-4 grid grid-cols-3 gap-2"
      >
        {metricKeys.map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={key === metric}
            title={
              key === "disk_percent" ? t("fleetMonitor.diskScope") : undefined
            }
            className={`min-w-0 rounded-md border p-2 text-left focus-visible:ring-2 focus-visible:ring-accent ${key === metric ? "border-accent bg-surface-active" : "border-border-subtle bg-background hover:bg-surface-hover"}`}
            onClick={() => setMetric(key)}
          >
            <span className="block break-words text-xs text-muted">
              {metrics[key]}
            </span>
            <strong className="font-semibold tabular-nums">
              {percent(machine.sample?.[key])}
            </strong>
            {key === "memory_percent" && memoryPressure && (
              <span className="block text-xs text-muted">
                {pressureLabels[memoryPressure]}
              </span>
            )}
            {capacities[key][0] != null && capacities[key][1] != null && (
              <span className="block text-xs tabular-nums text-muted">
                {key === "disk_percent"
                  ? t("fleetMonitor.diskCapacity", {
                      used: diskCapacity(capacities[key][0]),
                      total: diskCapacity(capacities[key][1]),
                    })
                  : capacities[key].map(diskCapacity).join(" / ")}
              </span>
            )}
          </button>
        ))}
      </div>
      <section className="mt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">
            {t("fleetMonitor.trend", "Resource trends")}
          </h3>
          <div
            className="app-segmented"
            role="group"
            aria-label={t("fleetMonitor.timeRange", "Time range")}
          >
            {[30, 60].map((minutes) => (
              <button
                key={minutes}
                type="button"
                className={`app-segmented-button ${range === minutes ? "app-segmented-button-active" : ""}`}
                aria-pressed={range === minutes}
                onClick={() => setRange(minutes)}
              >
                {t("fleetMonitor.minutes", "{{count}} min", { count: minutes })}
              </button>
            ))}
          </div>
        </div>
        <MetricTrend
          metric={metric}
          titles={metrics}
          thresholds={thresholds}
          memoryPressureAvailable={memoryPressure != null}
          history={machine.history}
          range={range * 60_000}
          end={currentTime}
        />
      </section>
      <Processes
        key={`${source}/${machine.id}/${machine.connection}`}
        machine={machine}
        source={source}
      />
    </aside>
  );
}

function Processes({
  machine,
  source,
}: {
  machine: FleetMachine;
  source: string;
}) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [processes, setProcesses] = useState<FleetProcess[]>();
  const [error, setError] = useState<string>();
  const [revision, setRevision] = useState(0);
  const fallback = t("fleetMonitor.processError", "Could not read processes.");
  const online = machine.connection === "online";

  useEffect(() => {
    if (!open || !online) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      try {
        const result = await fleetMonitorProcesses(source, machine.id);
        if (active) {
          setProcesses(result);
          setError(undefined);
        }
      } catch (cause) {
        if (active) setError(getErrorMessage(cause, fallback));
      } finally {
        if (active) timer = setTimeout(read, 10_000);
      }
    }
    void read();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, online, source, machine.id, revision, fallback]);

  return (
    <section
      className="mt-4 border-t border-border-subtle pt-3"
      aria-label={t("fleetMonitor.processes", "Processes")}
    >
      <button
        type="button"
        aria-expanded={open}
        className="app-button-ghost -ml-2 font-semibold"
        onClick={() => setOpen(!open)}
      >
        {t("fleetMonitor.processes", "Processes")}
      </button>
      {open &&
        (!online ? (
          <p className="p-2 text-sm text-muted">
            {t(
              "fleetMonitor.processOffline",
              "Process details require an online machine.",
            )}
          </p>
        ) : error ? (
          <div className="p-2">
            <p role="status" className="break-words text-sm text-warning">
              {error}
            </p>
            <button
              type="button"
              className="app-button-ghost mt-1"
              onClick={() => setRevision((value) => value + 1)}
            >
              {t("common.retry", "Retry")}
            </button>
          </div>
        ) : processes ? (
          <ProcessTable processes={processes} locale={i18n.language} />
        ) : (
          <p className="p-2 text-sm text-muted" role="status">
            {t("common.loading", "Loading…")}
          </p>
        ))}
    </section>
  );
}

function ProcessTable({
  processes,
  locale,
}: {
  processes: FleetProcess[];
  locale: string;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"cpu" | "memory">("cpu");
  const filtered = processes
    .filter((process) =>
      `${process.name} ${process.pid}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) =>
      sort === "cpu"
        ? (b.cpu_percent ?? -1) - (a.cpu_percent ?? -1)
        : (b.memory_bytes ?? -1) - (a.memory_bytes ?? -1),
    );
  const percent = new Intl.NumberFormat(locale, {
    style: "percent",
    maximumFractionDigits: 1,
  });
  return (
    <>
      <input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        className="app-input my-2 w-full"
        aria-label={t(
          "fleetMonitor.searchProcesses",
          "Search process name or PID",
        )}
        placeholder={t(
          "fleetMonitor.searchProcesses",
          "Search process name or PID",
        )}
      />
      {filtered.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-muted">
              <tr>
                <th scope="col" className="pb-2">
                  {t("fleetMonitor.processName", "Name / PID")}
                </th>
                <th
                  scope="col"
                  aria-sort={sort === "cpu" ? "descending" : "none"}
                  className="pb-2 text-right"
                >
                  <button
                    type="button"
                    className="app-button-ghost"
                    onClick={() => setSort("cpu")}
                  >
                    CPU
                  </button>
                </th>
                <th
                  scope="col"
                  aria-sort={sort === "memory" ? "descending" : "none"}
                  className="pb-2 text-right"
                >
                  <button
                    type="button"
                    className="app-button-ghost"
                    onClick={() => setSort("memory")}
                  >
                    {t("fleetMonitor.memory", "Memory")}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {filtered.map(({ pid, name, cpu_percent, memory_bytes }) => (
                <tr key={pid}>
                  <th scope="row" className="break-all py-2 font-normal">
                    {name} <span className="text-muted">{pid}</span>
                  </th>
                  <td className="text-right tabular-nums">
                    {cpu_percent == null
                      ? "—"
                      : percent.format(cpu_percent / 100)}
                  </td>
                  <td className="whitespace-nowrap text-right tabular-nums">
                    {processMemory(memory_bytes, locale)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="p-2 text-sm text-muted">
          {t("fleetMonitor.noProcesses", "No matching processes.")}
        </p>
      )}
    </>
  );
}
