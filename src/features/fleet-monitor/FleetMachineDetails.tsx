import { useEffect, useId, useState } from "react";
import { ChevronDown, ExternalLink, ListTree, X } from "lucide-react";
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
import { availableCapacity } from "./capacity";
import { metricKeys, type MetricKey } from "./timeline";

export function FleetMachineDetails({
  machine,
  source,
  close,
  metrics,
  connection,
  sampling,
}: {
  machine: FleetMachine;
  source: string;
  close: () => void;
  metrics: Record<MetricKey, string>;
  connection: string;
  sampling: string;
}) {
  const { t, i18n } = useTranslation();
  const processesId = useId();
  const [showProcesses, setShowProcesses] = useState(false);
  const percent = formatPercent(i18n.language);
  const name = machineName(machine, t("fleetMonitor.local", "This machine"));
  const title = t("fleetMonitor.machineDetails", "Details for {{machine}}", {
    machine: name,
  });
  const last = machine.sample?.at;
  const platform = [machine.os, machine.arch].filter(Boolean).join(" · ");
  const applicationUrl = new URLSearchParams({ machine: machine.id, source });
  const memoryPressure = machine.sample?.memory_pressure;
  const pressureLabels = {
    warning: t(
      "fleetMonitor.memoryPressureWarning",
      "Memory pressure elevated",
    ),
    critical: t(
      "fleetMonitor.memoryPressureCritical",
      "Memory pressure critical",
    ),
  };
  const sample = machine.sample;
  const capacities = {
    cpu_percent: [null, null],
    memory_percent: [
      diskCapacity(sample?.memory_used_bytes),
      diskCapacity(sample?.memory_total_bytes),
    ],
    disk_percent: [
      diskCapacity(sample?.disk_used_bytes),
      diskCapacity(sample?.disk_total_bytes),
    ],
  };
  const available = availableCapacity(sample);
  const { logical, physical } = machine.cpu_topology ?? {};
  const cpuCounts = [
    logical ? t("fleetMonitor.logicalCores", { count: logical }) : null,
    physical ? t("fleetMonitor.physicalCores", { count: physical }) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <aside
      className="min-w-0 border-t border-border-subtle bg-background p-3"
      aria-label={title}
    >
      <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-56">
          <h2 className="break-words text-base font-semibold text-primary">
            {name}
          </h2>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
            <span>
              {[connection, sampling, platform].filter(Boolean).join(" · ")}
            </span>
            {last !== undefined && (
              <time
                dateTime={new Date(last).toISOString()}
                className="tabular-nums"
              >
                {t("fleetMonitor.lastSample", "Last sample")}{" "}
                {new Date(last).toLocaleString(i18n.language)}
              </time>
            )}
          </div>
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <Link
            to={`/applications?${applicationUrl}`}
            className="app-button-secondary"
          >
            <ExternalLink size={14} aria-hidden="true" />
            {t("fleetMonitor.viewApplications", "Open application management")}
          </Link>
          <button
            type="button"
            className="app-button-ghost"
            aria-label={t("common.close", "Close")}
            onClick={close}
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      </header>
      <div
        role="group"
        aria-label={t("fleetMonitor.metrics", "Metrics")}
        className="fleet-machine-metrics mt-4 grid gap-2"
      >
        {metricKeys.map((key) => {
          const [used, total] = capacities[key];
          const capacity =
            used && total
              ? t(
                  key === "disk_percent"
                    ? "fleetMonitor.diskCapacity"
                    : "fleetMonitor.memoryCapacity",
                  { used, total },
                )
              : null;
          const usage = percent(sample?.[key]);
          const remaining = available[key];

          return (
            <div
              key={key}
              title={
                key === "disk_percent" ? t("fleetMonitor.diskScope") : undefined
              }
              className="flex min-w-0 flex-col gap-1 rounded-md border border-border-subtle bg-surface px-3 py-2.5"
            >
              <span className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm text-muted">
                <span>{metrics[key]}</span>
                {(remaining || capacity) && sample?.[key] != null && (
                  <span className="font-semibold tabular-nums text-secondary">
                    {t("fleetMonitor.usagePercent", { percent: usage })}
                  </span>
                )}
              </span>
              <strong className="text-2xl font-semibold leading-snug tabular-nums text-primary">
                {remaining
                  ? t("fleetMonitor.availableCapacity", {
                      available: remaining,
                    })
                  : (capacity ?? usage)}
              </strong>
              {remaining && capacity && (
                <span className="text-xs tabular-nums text-muted">
                  {capacity}
                </span>
              )}
              {key === "cpu_percent" && cpuCounts && (
                <span className="text-xs tabular-nums text-muted">
                  {cpuCounts}
                </span>
              )}
              {key === "memory_percent" &&
                memoryPressure &&
                memoryPressure !== "normal" && (
                  <span className="text-xs text-warning">
                    {pressureLabels[memoryPressure]}
                  </span>
                )}
            </div>
          );
        })}
      </div>
      <button
        type="button"
        className="app-button-ghost mt-2"
        aria-expanded={showProcesses}
        aria-controls={processesId}
        onClick={() => setShowProcesses(!showProcesses)}
      >
        <ListTree size={15} aria-hidden="true" />
        {t("fleetMonitor.processes")}
        <ChevronDown
          size={14}
          aria-hidden="true"
          className={showProcesses ? "rotate-180" : ""}
        />
      </button>
      <div id={processesId} hidden={!showProcesses}>
        {showProcesses && (
          <Processes
            key={machine.connection}
            machine={machine}
            source={source}
          />
        )}
      </div>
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
  const [processes, setProcesses] = useState<FleetProcess[]>();
  const [error, setError] = useState<string>();
  const [revision, setRevision] = useState(0);
  const fallback = t("fleetMonitor.processError", "Could not read processes.");
  const online = machine.connection === "online";

  useEffect(() => {
    if (!online) return;
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      try {
        const result = await fleetMonitorProcesses(source, machine.id);
        if (current) {
          setProcesses(result);
          setError(undefined);
        }
      } catch (cause) {
        if (current) setError(getErrorMessage(cause, fallback));
      } finally {
        if (current) timer = setTimeout(read, 10_000);
      }
    }
    void read();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [online, source, machine.id, revision, fallback]);

  if (!online) {
    return (
      <p className="p-2 text-sm text-muted">
        {t(
          "fleetMonitor.processOffline",
          "Process details require an online machine.",
        )}
      </p>
    );
  }
  if (error) {
    return (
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
    );
  }
  return processes ? (
    <ProcessTable processes={processes} locale={i18n.language} />
  ) : (
    <p className="p-2 text-sm text-muted" role="status">
      {t("common.loading", "Loading…")}
    </p>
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
        className="app-input my-2 w-full max-w-sm"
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
