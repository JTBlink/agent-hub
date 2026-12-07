import { useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CircleAlert, List, RefreshCw, Server, Unplug } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { HerdrMachineSidebarControls } from "@app/herdr";
import { MachineList } from "../../components/MachineList";
import { ThemedSelect } from "../../components/ThemedSelect";
import { SidebarVisibilityContext } from "../../hooks/sidebarVisibility";
import { getErrorMessage } from "../../lib/error";
import { markFleetAlertsRead, type FleetAlert } from "./api";
import { FleetMachineDetails } from "./FleetMachineDetails";
import { FleetAlertRows, FleetMachineRows } from "./FleetMonitorRows";
import { FleetSettingsControl } from "./FleetSettingsControl";
import { machineName } from "./format";
import { metricKeys, type MetricKey } from "./timeline";
import { useFleetSnapshot } from "./useFleetSnapshot";
import "./fleet-monitor.css";

type Filter = "all" | "online" | "attention" | "offline" | "alerts";
type Sort = "attention" | MetricKey;
const filters: Filter[] = ["all", "online", "attention", "offline", "alerts"];
const sortModes: Sort[] = ["attention", ...metricKeys];

export function FleetMonitorPage() {
  const { t } = useTranslation();
  const sidebar = useContext(SidebarVisibilityContext)?.routeSidebarContainer;
  const [params, setParams] = useSearchParams();
  const source = params.get("source") || "default";
  const machineId = params.get("machine");
  const filter = filters.find((item) => item === params.get("view")) ?? "all";
  const query = params.get("q") ?? "";
  const sort =
    sortModes.find((item) => item === params.get("sort")) ?? "attention";
  const [readsInFlight, setReadsInFlight] = useState(0);
  const [actionError, setActionError] = useState<string>();
  const { snapshot, error, refresh, reload, sources } = useFleetSnapshot(
    source,
    t("fleetMonitor.readError", "Could not read machine status."),
  );

  const metrics: Record<MetricKey, string> = {
    cpu_percent: "CPU",
    memory_percent: t("fleetMonitor.memory", "Memory"),
    disk_percent: t("fleetMonitor.disk", "System disk"),
  };
  const labels: Record<Filter, string> = {
    all: t("fleetMonitor.all", "All"),
    online: t("fleetMonitor.online", "Online"),
    offline: t("fleetMonitor.offline", "Offline"),
    attention: t("fleetMonitor.attention", "Needs attention"),
    alerts: t("fleetMonitor.alerts", "Alerts"),
  };
  const connectionLabels = {
    ...labels,
    unknown: t("fleetMonitor.connectionUnknown", "Unknown connection"),
  };
  const samplingLabels = {
    pending: t("fleetMonitor.samplingPending", "Waiting for sample"),
    fresh: t("fleetMonitor.samplingFresh", "Live"),
    stale: t("fleetMonitor.samplingStale", "Last known readings"),
    unavailable: t("fleetMonitor.samplingUnavailable", "Sample unavailable"),
  };
  const alertLabels: Record<FleetAlert["kind"], string> = {
    cpu: t("fleetMonitor.alertCpu", "High CPU usage"),
    memory: t("fleetMonitor.alertMemory", "High memory usage"),
    disk: t("fleetMonitor.alertDisk", "High disk usage"),
    sampling: t("fleetMonitor.alertSampling", "Sampling interrupted"),
    offline: t("fleetMonitor.alertOffline", "Machine offline"),
  };
  const machines = snapshot?.machines ?? [];
  const alarms = snapshot?.alerts ?? [];
  const machinesById = new Map(
    machines.map((machine) => [machine.id, machine]),
  );
  const sourceNames = new Map(sources?.map(({ id, name }) => [id, name]));
  const activeAlarms = new Set(
    alarms
      .filter(
        (alert) =>
          alert.resolved_at === null &&
          (alert.session === null || alert.session === source),
      )
      .map((alert) => alert.machine_id),
  );
  const matchingQuery = query.trim().toLowerCase();
  const localName = t("fleetMonitor.local", "This machine");
  const selected = machineId === null ? undefined : machinesById.get(machineId);
  function canLocateAlert(alert: FleetAlert) {
    return alert.session !== null && alert.session !== source
      ? sourceNames.has(alert.session)
      : machinesById.has(alert.machine_id);
  }

  const unreadIds = alarms
    .filter((alert) => !alert.read)
    .map((alert) => alert.id);
  const counts: Record<Filter, number> = {
    all: machines.length,
    online: machines.filter(({ connection }) => connection === "online").length,
    offline: machines.filter(({ connection }) => connection === "offline")
      .length,
    attention: machines.filter(({ id }) => activeAlarms.has(id)).length,
    alerts: unreadIds.length,
  };
  const visible = machines
    .filter((machine) => {
      const matchesFilter =
        filter === "all" ||
        (filter === "attention"
          ? activeAlarms.has(machine.id)
          : machine.connection === filter);
      return (
        matchesFilter &&
        [machineName(machine, localName), machine.os, machine.arch]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(matchingQuery)
      );
    })
    .sort((a, b) => {
      if (sort !== "attention") {
        const metric = (b.sample?.[sort] ?? -1) - (a.sample?.[sort] ?? -1);
        if (metric) return metric;
      }
      return (
        Number(activeAlarms.has(b.id)) - Number(activeAlarms.has(a.id)) ||
        Number(b.connection === "offline") -
          Number(a.connection === "offline") ||
        Number(b.local) - Number(a.local) ||
        a.name.localeCompare(b.name)
      );
    });
  const visibleAlarms = alarms
    .filter((alert) => {
      const name = alert.session ? alert.machine_name : localName;
      return `${name} ${sourceNames.get(alert.session ?? "") ?? ""} ${alertLabels[alert.kind]}`
        .toLowerCase()
        .includes(matchingQuery);
    })
    .sort(
      (a, b) => Number(a.read) - Number(b.read) || b.updated_at - a.updated_at,
    );

  function updateRoute(values: Record<string, string | null>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(values)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  }

  function selectFilter(value: Filter) {
    updateRoute({ view: value === "all" ? null : value });
  }

  useEffect(() => {
    if (
      machineId &&
      snapshot?.loaded &&
      !snapshot.refreshing &&
      !snapshot.error &&
      !snapshot.machines.some(({ id }) => id === machineId)
    ) {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.delete("machine");
          return next;
        },
        { replace: true },
      );
    }
  }, [machineId, snapshot, setParams]);

  function unreadForMachine(id: string, scope: string | null) {
    return alarms
      .filter(
        (alert) =>
          !alert.read && alert.machine_id === id && alert.session === scope,
      )
      .map(({ id }) => id);
  }

  function selectMachine(id: string | null) {
    updateRoute({ machine: id });
    if (id)
      void readAlerts(
        unreadForMachine(id, machinesById.get(id)?.local ? null : source),
      );
  }

  async function readAlerts(ids: string[]) {
    if (ids.length === 0) return;
    setReadsInFlight((count) => count + 1);
    setActionError(undefined);
    try {
      await markFleetAlertsRead(ids);
      reload();
    } catch (cause) {
      setActionError(
        getErrorMessage(
          cause,
          t("fleetMonitor.markError", "Could not mark alerts as read."),
        ),
      );
    } finally {
      setReadsInFlight((count) => count - 1);
    }
  }

  const sidebarMachines = machines.map((machine) => ({
    id: machine.id,
    name: machineName(machine, localName),
    local: machine.local,
    online: machine.connection === "online",
    status: connectionLabels[machine.connection],
  }));
  const sourceKnown = sources?.some(({ id }) => id === source);
  const sourceSelect =
    sources?.length && (sources.length > 1 || !sourceKnown) ? (
      <label className="grid gap-1 text-xs text-muted">
        {t("fleetMonitor.remoteSource", "Remote machine source")}
        <ThemedSelect
          aria-label={t("fleetMonitor.remoteSource", "Remote machine source")}
          value={source}
          onChange={(event) =>
            updateRoute({
              source: event.target.value,
              machine: selected?.local ? selected.id : null,
            })
          }
        >
          {!sourceKnown && (
            <option value={source} disabled>
              {source}
            </option>
          )}
          {sources.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </ThemedSelect>
      </label>
    ) : null;

  return (
    <main className="fleet-monitor flex min-w-0 flex-col gap-3">
      {sidebar &&
        createPortal(
          <aside className="flex min-h-0 flex-1 flex-col">
            <nav
              aria-label={t("fleetMonitor.title", "Fleet monitor")}
              className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-2"
            >
              <button
                type="button"
                className="applications-sidebar-item text-xs"
                aria-current={
                  !selected && filter !== "alerts" ? "page" : undefined
                }
                onClick={() => updateRoute({ machine: null, view: null })}
              >
                <List size={15} aria-hidden="true" />
                {t("fleetMonitor.overview", "Monitor overview")}
              </button>
              <h2 className="mt-3 px-2 text-xs font-semibold text-secondary">
                {t("fleetMonitor.targetMachines", "Target machines")}{" "}
                <span className="text-muted">{machines.length}</span>
              </h2>
              <MachineList
                machines={sidebarMachines.filter(({ local }) => local)}
                selectedId={machineId}
                onSelect={selectMachine}
                buttonClassName="applications-sidebar-item min-w-0 text-xs"
                currentPage
                renderRow={(_, { button }) => button}
              />
              <div className="px-2">{sourceSelect}</div>
              <MachineList
                machines={sidebarMachines.filter(({ local }) => !local)}
                selectedId={machineId}
                onSelect={selectMachine}
                buttonClassName="applications-sidebar-item min-w-0 text-xs"
                currentPage
                renderRow={(_, { button }) => button}
              />
            </nav>
            <HerdrMachineSidebarControls
              session={source}
              selectedId={machineId}
              onSelect={selectMachine}
              onMachinesChanged={refresh}
            />
          </aside>,
          sidebar,
        )}
      <header className="app-page-header app-toolbar">
        <div>
          <h1 className="app-page-title">
            {t("fleetMonitor.title", "Fleet monitor")}
          </h1>
          <p className="app-page-subtitle">
            {t(
              "fleetMonitor.subtitle",
              "Local machine and paired Herdr machines",
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!sidebar && sourceSelect}
          <button
            type="button"
            className="app-button-secondary"
            onClick={refresh}
          >
            <RefreshCw size={14} aria-hidden="true" />
            {t("fleetMonitor.refresh", "Refresh")}
          </button>
          <FleetSettingsControl />
        </div>
      </header>

      {(error || snapshot?.error || actionError) && (
        <p
          className="break-words rounded-md border border-border-subtle bg-surface px-3 py-2 text-sm text-warning"
          role="status"
        >
          {error ?? snapshot?.error ?? actionError}
        </p>
      )}

      {snapshot &&
        (snapshot.refreshing || (!snapshot.loaded && !snapshot.error)) && (
          <p className="text-xs text-muted" role="status">
            {t("fleetMonitor.refreshingInventory", "Refreshing machine list…")}
          </p>
        )}
      {!snapshot ? (
        <p role="status" className="p-3 text-sm text-muted">
          {error
            ? t("fleetMonitor.unavailable", "Machine status is unavailable.")
            : t("common.loading", "Loading…")}
        </p>
      ) : (
        <>
          <section
            className="fleet-monitor-summary grid grid-cols-2 gap-2"
            aria-label={t("fleetMonitor.overview", "Monitor overview")}
          >
            {(
              [
                ["all", Server],
                ["online", Server],
                ["attention", CircleAlert],
                ["offline", Unplug],
              ] as const
            ).map(([key, Icon]) => (
              <button
                key={key}
                type="button"
                aria-pressed={filter === key}
                className="flex items-center gap-3 rounded-md border border-border-subtle bg-surface p-3 text-left hover:bg-surface-hover aria-pressed:bg-surface-active"
                onClick={() => selectFilter(key)}
              >
                <Icon size={18} aria-hidden="true" className="text-accent" />
                <span className="min-w-0">
                  <span className="block text-xs text-muted">
                    {labels[key]}
                  </span>
                  <strong className="text-lg tabular-nums">
                    {counts[key]}
                    {key === "online" && (
                      <span className="text-sm text-muted">
                        {" "}
                        / {counts.all}
                      </span>
                    )}
                  </strong>
                </span>
              </button>
            ))}
          </section>

          <div
            className={`grid min-w-0 items-start gap-3 ${selected ? "fleet-monitor-with-details" : ""}`}
          >
            <section
              className="min-w-0 rounded-md border border-border-subtle bg-surface"
              aria-label={labels[filter]}
            >
              <div className="space-y-2 p-3">
                <div className="app-toolbar">
                  <h2 className="text-sm font-semibold">
                    {filter === "alerts"
                      ? labels.alerts
                      : t("fleetMonitor.targetMachines", "Target machines")}
                  </h2>
                  <input
                    type="search"
                    className="app-input max-w-full"
                    value={query}
                    onChange={(event) =>
                      updateRoute({ q: event.target.value || null })
                    }
                    aria-label={t(
                      "fleetMonitor.search",
                      "Search machines or alerts",
                    )}
                    placeholder={t(
                      "fleetMonitor.search",
                      "Search machines or alerts",
                    )}
                  />
                </div>
                <div className="app-toolbar">
                  <div
                    role="group"
                    aria-label={t("fleetMonitor.filters", "Machine filters")}
                    className="app-segmented flex-wrap"
                  >
                    {filters.map((value) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={value === filter}
                        className={`app-segmented-button ${filter === value ? "app-segmented-button-active" : ""}`}
                        onClick={() => selectFilter(value)}
                      >
                        {labels[value]}{" "}
                        <span className="rounded bg-background px-1 tabular-nums">
                          {counts[value]}
                        </span>
                      </button>
                    ))}
                  </div>
                  {filter === "alerts" ? (
                    <button
                      type="button"
                      className="app-button-ghost"
                      disabled={readsInFlight > 0 || !unreadIds.length}
                      onClick={() => void readAlerts(unreadIds)}
                    >
                      {t("fleetMonitor.markAllRead", "Mark all as read")}
                    </button>
                  ) : (
                    <ThemedSelect
                      aria-label={t("fleetMonitor.sort", "Sort machines")}
                      value={sort}
                      onChange={(event) => {
                        const next = sortModes.find(
                          (item) => item === event.target.value,
                        );
                        if (next)
                          updateRoute({
                            sort: next === "attention" ? null : next,
                          });
                      }}
                    >
                      {sortModes.map((item) => (
                        <option key={item} value={item}>
                          {item === "attention"
                            ? labels.attention
                            : metrics[item]}
                        </option>
                      ))}
                    </ThemedSelect>
                  )}
                </div>
              </div>

              {filter === "alerts" ? (
                <FleetAlertRows
                  visibleAlarms={visibleAlarms}
                  canLocate={canLocateAlert}
                  sources={sourceNames}
                  openAlert={(alert) => {
                    if (canLocateAlert(alert))
                      updateRoute({
                        source: alert.session ?? source,
                        machine: alert.machine_id,
                      });
                    void readAlerts(
                      unreadForMachine(alert.machine_id, alert.session),
                    );
                  }}
                  alertLabels={alertLabels}
                />
              ) : (
                <FleetMachineRows
                  visible={visible}
                  machineId={machineId}
                  selectMachine={selectMachine}
                  connectionLabels={connectionLabels}
                  samplingLabels={samplingLabels}
                  activeAlarms={activeAlarms}
                  metrics={metrics}
                />
              )}
            </section>
            {selected && (
              <FleetMachineDetails
                key={`${source}/${selected.id}`}
                machine={selected}
                source={source}
                metrics={metrics}
                thresholds={snapshot.thresholds}
                connection={connectionLabels[selected.connection]}
                sampling={samplingLabels[selected.sampling]}
                close={() => selectMachine(null)}
              />
            )}
          </div>
        </>
      )}
    </main>
  );
}
