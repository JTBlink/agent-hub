import { useAgentContextSource } from "../../hooks/useAgentSidebar";
import { useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  PanelLeftOpen,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FleetPins, useFleetPins } from "./useFleetPins";
import { FleetSidebar } from "./FleetSidebar";
import { workbenchModules } from "../../app/product/workbench";
import { ThemedSelect } from "../../components/ThemedSelect";
import { SidebarVisibilityContext } from "../../hooks/sidebarVisibility";
import { getErrorMessage } from "../../lib/error";
import { markFleetAlertsRead, type FleetAlert } from "./api";
import { FleetOverview } from "./FleetOverview";
import { fleetView, sortMachines, sortModes } from "./filters";
import { FleetAlertRows } from "./FleetMonitorRows";
import { FleetSettingsControl } from "./FleetSettingsControl";
import { machineName, machineSearchText, machineHostname } from "./format";
import { fleetMachineIndex, metricLabels } from "./machineIndex";
import { agentPageRequest } from "../../lib/agentSidebarContext";
import { fleetSummary, machineRequest } from "./agentContext";
import { useFleetSnapshot } from "./useFleetSnapshot";
import "./fleet-monitor.css";

const dashboardPath = workbenchModules["fleet-monitor"].path;

export function FleetMonitorPage({
  alertsOnly = false,
}: {
  alertsOnly?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const sidebarContext = useContext(SidebarVisibilityContext);
  const sidebar = sidebarContext?.routeSidebarContainer;
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();

  const source = params.get("source") || "default";
  const pins = useFleetPins(source);
  const machineParam = params.get("machine");
  const showAlerts = alertsOnly || params.get("view") === "alerts";
  const alertQuery = params.get("alertQ") ?? "";
  const query = params.get("q") ?? "";
  const sort = sortModes.find((item) => item === params.get("sort")) ?? "name";
  const [readsInFlight, setReadsInFlight] = useState(0);
  const [actionError, setActionError] = useState<string>();
  const { snapshot, error, refresh, reload, sources, manual } =
    useFleetSnapshot(
      source,
      t("fleetMonitor.readError", "Could not read machine status."),
    );

  const targets =
    manual?.started != null
      ? (snapshot?.machines.filter(
          (machine) => !machine.local && machine.connection === "online",
        ) ?? [])
      : [];
  const waiting = targets.filter(
    (machine) => (machine.last_attempt_at ?? 0) < (manual?.started ?? 0),
  );

  const metrics = metricLabels(t);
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
  const machineId = machineParam || null;
  const view = fleetView(params.get("view"));
  const sourceNames = new Map(sources?.map(({ id, name }) => [id, name]));
  const { alertLabels, machines, alarms, machinesById, activeAlarms } =
    fleetMachineIndex(snapshot, t);
  const matchingQuery = query.trim().toLowerCase();
  const localName = t("fleetMonitor.local", "This machine");

  const visible = machines
    .filter((machine) =>
      machineSearchText(machine, localName).includes(matchingQuery),
    )
    .sort(sortMachines(sort, activeAlarms, pins.ids));
  const displayed = visible.filter(
    (machine) =>
      view === "all" ||
      (view === "attention"
        ? activeAlarms.has(machine.id)
        : machine.connection === view),
  );
  const selected = displayed.find((machine) => machine.id === machineId);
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
  useAgentContextSource(() => {
    if (!showAlerts && selected)
      return machineRequest(t, i18n.language, {
        source,
        machine: selected,
        connection: connectionLabels[selected.connection],
        sampling: samplingLabels[selected.sampling],
        reasons: activeAlarms.get(selected.id),
      });
    const request = agentPageRequest({
      id: `fleet:${source}:${showAlerts ? "alerts" : "overview"}`,
      title: t("fleetMonitor.title"),
      fields: [
        { label: t("fleetMonitor.remoteSource"), value: source },
        ...(showAlerts
          ? [{ label: labels.alerts, value: snapshot && alarms.length }]
          : [
              { label: labels.online, value: snapshot && counts.online },
              { label: labels.offline, value: snapshot && counts.offline },
            ]),
        { label: labels.attention, value: snapshot && counts.attention },
      ],
    });
    if (!showAlerts && request.sections?.[0])
      request.sections[0].items = fleetSummary(
        t,
        i18n.language,
        displayed,
        connectionLabels,
      );
    return request;
  });
  const visibleAlarms = alarms
    .filter((alert) => {
      const name = alert.session ? alert.machine_name : localName;
      return `${name} ${sourceNames.get(alert.session ?? "") ?? ""} ${alertLabels[alert.kind]}`
        .toLowerCase()
        .includes(alertQuery.trim().toLowerCase());
    })
    .sort(
      (a, b) =>
        Number(a.resolved_at !== null) - Number(b.resolved_at !== null) ||
        Number(a.read) - Number(b.read) ||
        b.updated_at - a.updated_at,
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
    next.delete("machine");
    next.delete("view");
    return next;
  }

  function openMachine(id: string | null, machineSource = source) {
    if (!showAlerts) {
      updateRoute({ machine: id });
      return;
    }
    const next = dashboardSearch();
    next.set("source", machineSource);
    if (id) next.set("machine", id);
    next.delete("q");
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
    if (!showAlerts && id && !displayed.some((machine) => machine.id === id))
      updateRoute({ machine: id, view: null, q: null });
    else openMachine(id);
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

  const showEmpty = !!snapshot?.loaded && !snapshot.error && !error;
  const sidebarMachines = visible.map((machine) => {
    const online = machine.connection === "online";
    const reasons = activeAlarms.get(machine.id);
    const name = machineName(machine, localName);
    const hostname = machineHostname(machine, name);
    const showSampling = online && machine.sampling !== "fresh";
    return {
      id: machine.id,
      name,
      local: machine.local,
      online,
      status: connectionLabels[machine.connection],
      description: [machine.os, machine.arch].filter(Boolean).join(" "),
      detail: (hostname || reasons || showSampling) && (
        <>
          {hostname && (
            <span className="block truncate text-muted" title={hostname}>
              {hostname}
            </span>
          )}
          {showSampling && (
            <span
              className={
                machine.sampling === "pending"
                  ? "block text-muted"
                  : "block text-warning"
              }
            >
              {samplingLabels[machine.sampling]}
            </span>
          )}
          {reasons && (
            <span className="mt-1 flex items-start gap-1 text-warning">
              <TriangleAlert
                size={13}
                className="mt-0.5 shrink-0"
                aria-hidden="true"
              />
              <span className="min-w-0 break-words">{reasons.join(" / ")}</span>
            </span>
          )}
        </>
      ),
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
              machine: null,
              q: null,
              view: null,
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

  let refreshStatus = "";
  if (manual && waiting.length > 0) {
    refreshStatus = t("fleetMonitor.refreshProgress", {
      done: targets.length - waiting.length,
      total: targets.length,
      names: waiting.map((machine) => machine.name).join(", "),
    });
  } else if (manual) {
    refreshStatus = t("fleetMonitor.refreshing");
  } else if (
    snapshot &&
    (snapshot.refreshing || (!snapshot.loaded && !snapshot.error))
  ) {
    refreshStatus = t(
      "fleetMonitor.refreshingInventory",
      "Refreshing machine list…",
    );
  }

  return (
    <main className="fleet-monitor flex min-w-0 flex-col gap-3">
      {sidebar &&
        createPortal(
          <FleetPins.Provider value={pins}>
            <FleetSidebar
              source={source}
              sourceSelect={sourceSelect}
              machines={sidebarMachines}
              machineId={showAlerts ? null : machineId}
              selectMachine={selectMachine}
              loaded={showEmpty}
              query={query}
              sort={sort}
              metrics={metrics}
              updateRoute={updateRoute}
              refresh={refresh}
            />
          </FleetPins.Provider>,
          sidebar,
        )}
      <header className="app-page-header app-toolbar">
        <div className="flex grow items-center gap-2">
          <h1 className="app-page-title shrink-0">
            {showAlerts
              ? labels.alerts
              : t("fleetMonitor.title", "Fleet monitor")}
          </h1>
          <span
            role="status"
            className="w-0 grow truncate text-xs text-muted"
            title={refreshStatus || undefined}
          >
            {refreshStatus}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!sidebar && !showAlerts && sourceSelect}
          {!showAlerts &&
            alarms.length > 0 &&
            alarms.every((alarm) => alarm.resolved_at !== null) && (
              <Link
                className="app-button-secondary"
                to={{
                  pathname: `${dashboardPath}/alerts`,
                  search: dashboardSearch().toString(),
                }}
              >
                {labels.alerts}
              </Link>
            )}
          {showAlerts && (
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
          )}
          {sidebarContext &&
            (!sidebar || !sidebarContext.resourcePanelVisible) && (
              <button
                type="button"
                className="app-button-secondary"
                onClick={() =>
                  sidebarContext.openSidebarPanel
                    ? sidebarContext.openSidebarPanel("fleet-monitor")
                    : sidebarContext.setResourcePanelVisible(true)
                }
              >
                <PanelLeftOpen size={14} aria-hidden="true" />
                {t("fleetMonitor.targetMachines")}
              </button>
            )}
          <button
            type="button"
            className="app-button-secondary"
            disabled={!!manual}
            aria-busy={!!manual}
            onClick={refresh}
          >
            <RefreshCw
              className={manual ? "motion-safe:animate-spin" : undefined}
              size={14}
              aria-hidden="true"
            />
            {t("fleetMonitor.refresh", "Refresh")}
          </button>
          <FleetSettingsControl />
        </div>
      </header>

      {(error || snapshot?.error || actionError || pins.error) && (
        <p
          className="break-words rounded-md border border-border-subtle bg-surface px-3 py-2 text-sm text-warning"
          role="status"
        >
          {error ?? snapshot?.error ?? actionError ?? pins.error}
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
        <FleetPins.Provider value={pins}>
          <FleetOverview
            counts={counts}
            labels={connectionLabels}
            samplingLabels={samplingLabels}
            metrics={metrics}
            source={source}
            machines={displayed}
            selectedId={machineId}
            alarms={activeAlarms}
            view={view}
            query={query}
            sort={sort}
            updateRoute={updateRoute}
            showEmpty={showEmpty}
          />
        </FleetPins.Provider>
      )}
    </main>
  );
}
