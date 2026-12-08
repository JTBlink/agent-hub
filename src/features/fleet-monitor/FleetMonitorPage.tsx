import { useAgentPageContext } from "../../hooks/useAgentSidebar";
import { useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Bell, RefreshCw } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { HerdrMachineSidebarControls } from "@app/herdr";
import { MachineList } from "../../components/MachineList";
import { workbenchModules } from "../../app/product/workbench";
import { ThemedSelect } from "../../components/ThemedSelect";
import { SidebarVisibilityContext } from "../../hooks/sidebarVisibility";
import { getErrorMessage } from "../../lib/error";
import { markFleetAlertsRead, type FleetAlert } from "./api";
import { FleetMachineDetails } from "./FleetMachineDetails";
import { FleetAlertRows } from "./FleetMonitorRows";
import { FleetSettingsControl } from "./FleetSettingsControl";
import { machineName } from "./format";
import { metricKeys, type MetricKey } from "./timeline";
import { useFleetSnapshot } from "./useFleetSnapshot";
import "./fleet-monitor.css";

type Sort = "attention" | MetricKey;
const overviewStatuses = ["all", "online", "attention", "offline"] as const;
const dashboardPath = workbenchModules["fleet-monitor"].path;
const sortModes: Sort[] = ["attention", ...metricKeys];

export function FleetMonitorPage({
  alertsOnly = false,
}: {
  alertsOnly?: boolean;
}) {
  const { t } = useTranslation();
  const sidebarContext = useContext(SidebarVisibilityContext);
  const sidebar = sidebarContext?.routeSidebarContainer;
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();

  const source = params.get("source") || "default";
  const machineParam = params.get("machine");
  const showAlerts = alertsOnly || params.get("view") === "alerts";
  const alertQuery = params.get("alertQ") ?? "";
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
  const labels = {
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
  const machineId =
    machineParam === null && !showAlerts
      ? (machines.find(({ local }) => local)?.id ?? null)
      : machineParam || null;
  const alarms = snapshot?.alerts ?? [];
  const machinesById = new Map(
    machines.map((machine) => [machine.id, machine]),
  );
  const sourceNames = new Map(sources?.map(({ id, name }) => [id, name]));
  const activeAlerts = new Map(
    alarms
      .filter(
        (alert) =>
          alert.resolved_at === null &&
          (alert.session === null || alert.session === source),
      )
      .map((alert) => [alert.machine_id, alert]),
  );
  const activeAlarms = new Set(activeAlerts.keys());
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
  const counts = {
    all: machines.length,
    online: machines.filter(({ connection }) => connection === "online").length,
    offline: machines.filter(({ connection }) => connection === "offline")
      .length,
    attention: machines.filter(({ id }) => activeAlarms.has(id)).length,
  };
  useAgentPageContext(() => ({
    id: `fleet:${source}:${showAlerts ? "alerts" : (selected?.id ?? "overview")}`,
    title: t("fleetMonitor.title"),
    fields: showAlerts
      ? [
          { label: t("fleetMonitor.alerts"), value: snapshot && alarms.length },
          {
            label: t("fleetMonitor.attention"),
            value: snapshot && counts.attention,
          },
        ]
      : selected
        ? [
            {
              label: t("agentSidebar.item"),
              value: machineName(selected, localName),
            },
            {
              label: t("fleetMonitor.status"),
              value: connectionLabels[selected.connection],
            },
            {
              label: t("agentSidebar.system"),
              value: [selected.os, selected.arch].filter(Boolean).join(" · "),
            },
          ]
        : [
            {
              label: t("fleetMonitor.online"),
              value: snapshot && counts.online,
            },
            {
              label: t("fleetMonitor.offline"),
              value: snapshot && counts.offline,
            },
            {
              label: t("fleetMonitor.attention"),
              value: snapshot && counts.attention,
            },
          ],
  }));
  const visible = machines
    .filter((machine) =>
      [machineName(machine, localName), machine.os, machine.arch]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(matchingQuery),
    )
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
        .includes(alertQuery.trim().toLowerCase());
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

  function dashboardSearch() {
    const next = new URLSearchParams(params);
    next.delete("alertQ");
    next.delete("panel");
    next.delete("view");
    return next;
  }

  function openMachine(id: string | null, machineSource = source) {
    if (!showAlerts) {
      updateRoute({ machine: id ?? "" });
      return;
    }
    const next = dashboardSearch();
    next.set("source", machineSource);
    next.set("machine", id ?? "");
    void navigate({ pathname: dashboardPath, search: next.toString() });
  }

  useEffect(() => {
    if (
      machineParam &&
      snapshot?.loaded &&
      !snapshot.refreshing &&
      !snapshot.error &&
      !snapshot.machines.some(({ id }) => id === machineParam)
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
  }, [machineParam, snapshot, setParams]);

  function unreadForMachine(id: string, scope: string | null) {
    return alarms
      .filter(
        (alert) =>
          !alert.read && alert.machine_id === id && alert.session === scope,
      )
      .map(({ id }) => id);
  }

  function selectMachine(id: string | null) {
    openMachine(id);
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

  const sidebarMachines = visible.map((machine) => {
    const online = machine.connection === "online";
    const alert = activeAlerts.get(machine.id);
    const samplingIssue = online && machine.sampling !== "fresh";
    return {
      id: machine.id,
      name: machineName(machine, localName),
      local: machine.local,
      online,
      warning:
        (samplingIssue && machine.sampling !== "pending") ||
        (online && alert !== undefined),
      status: samplingIssue
        ? samplingLabels[machine.sampling]
        : online && alert
          ? alertLabels[alert.kind]
          : connectionLabels[machine.connection],
    };
  });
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
              machine: selected?.local
                ? selected.id
                : machineParam === ""
                  ? ""
                  : null,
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
              <h2 className="px-2 py-1 text-xs font-semibold text-secondary">
                {t("fleetMonitor.targetMachines", "Target machines")}
              </h2>
              <div className="flex min-w-0 flex-wrap gap-2 px-2 pb-1">
                <input
                  type="search"
                  className="app-input min-w-0 flex-1"
                  value={query}
                  onChange={(event) =>
                    updateRoute({ q: event.target.value || null })
                  }
                  aria-label={t("fleetMonitor.searchMachines")}
                  placeholder={t("fleetMonitor.searchMachines")}
                />
                <ThemedSelect
                  aria-label={t("fleetMonitor.sort", "Sort machines")}
                  value={sort}
                  fitContent
                  onChange={(event) =>
                    updateRoute({
                      sort:
                        event.target.value === "attention"
                          ? null
                          : event.target.value,
                    })
                  }
                >
                  {sortModes.map((item) => (
                    <option key={item} value={item}>
                      {item === "attention" ? labels.attention : metrics[item]}
                    </option>
                  ))}
                </ThemedSelect>
              </div>
              <MachineList
                machines={sidebarMachines.filter(({ local }) => local)}
                selectedId={showAlerts ? null : machineId}
                onSelect={selectMachine}
                buttonClassName="applications-sidebar-item min-w-0 text-xs"
                currentPage
                renderRow={(_, { button }) => button}
              />
              <div className="px-2">{sourceSelect}</div>
              <MachineList
                machines={sidebarMachines.filter(({ local }) => !local)}
                selectedId={showAlerts ? null : machineId}
                onSelect={selectMachine}
                buttonClassName="applications-sidebar-item min-w-0 text-xs"
                currentPage
                renderRow={(_, { button }) => button}
              />
              {snapshot?.loaded && sidebarMachines.length === 0 && (
                <p className="px-2 py-1 text-xs text-muted">
                  {t("fleetMonitor.noMachines", "No matching machines.")}
                </p>
              )}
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
            {showAlerts
              ? labels.alerts
              : t("fleetMonitor.title", "Fleet monitor")}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!sidebar && !showAlerts && sourceSelect}
          {showAlerts ? (
            <Link
              className="app-button-secondary"
              to={{
                pathname: dashboardPath,
                search: dashboardSearch().toString(),
              }}
            >
              <ArrowLeft size={14} aria-hidden="true" />
              {t("fleetMonitor.overview", "Monitor overview")}
            </Link>
          ) : (
            (!sidebar || !sidebarContext?.resourcePanelVisible) && (
              <Link
                className="app-button-secondary"
                to={{
                  pathname: `${dashboardPath}/alerts`,
                  search: params.toString(),
                }}
              >
                <Bell size={14} aria-hidden="true" />
                {labels.alerts}
              </Link>
            )
          )}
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
      ) : showAlerts ? (
        <section className="app-panel" aria-label={labels.alerts}>
          <div className="app-toolbar p-3">
            <input
              type="search"
              className="app-input max-w-full"
              value={alertQuery}
              onChange={(event) =>
                updateRoute({ alertQ: event.target.value || null })
              }
              aria-label={t("fleetMonitor.searchAlerts")}
              placeholder={t("fleetMonitor.searchAlerts")}
            />
            <button
              type="button"
              className="app-button-ghost"
              disabled={readsInFlight > 0 || !unreadIds.length}
              onClick={() => void readAlerts(unreadIds)}
            >
              {t("fleetMonitor.markAllRead", "Mark all as read")}
            </button>
          </div>
          <FleetAlertRows
            visibleAlarms={visibleAlarms}
            canLocate={canLocateAlert}
            sources={sourceNames}
            openAlert={(alert) => {
              if (canLocateAlert(alert))
                openMachine(alert.machine_id, alert.session ?? source);
              void readAlerts(
                unreadForMachine(alert.machine_id, alert.session),
              );
            }}
            alertLabels={alertLabels}
          />
        </section>
      ) : (
        <>
          <section
            className="app-panel p-4"
            aria-label={t("fleetMonitor.overview", "Monitor overview")}
          >
            <h2 className="mb-3 text-sm font-semibold">
              {t("fleetMonitor.overview", "Monitor overview")}
            </h2>
            <dl className="fleet-overview-counts grid gap-y-3">
              {overviewStatuses.map((value) => (
                <div key={value} className="min-w-0">
                  <dt className="text-xs text-muted">{labels[value]}</dt>
                  <dd className="mt-0.5 text-xl font-semibold tabular-nums">
                    {counts[value]}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
          {selected ? (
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
          ) : (
            <p className="self-start p-2 text-sm text-muted">
              {t("fleetMonitor.selectMachine")}
            </p>
          )}
        </>
      )}
    </main>
  );
}
