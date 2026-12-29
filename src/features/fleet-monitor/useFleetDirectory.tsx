import { useTranslation } from "react-i18next";
import { TriangleAlert } from "lucide-react";
import { ThemedSelect } from "../../components/ThemedSelect";
import { sortMachines, sortModes } from "./filters";
import { useFleetPins } from "./useFleetPins";
import { useFleetSnapshot } from "./useFleetSnapshot";
import { machineName, machineSearchText, machineHostname } from "./format";
import { fleetMachineIndex, metricLabels } from "./machineIndex";

// Both workspaces must use the same source, inventory, filters and pin order.
export function useFleetDirectory(
  params: URLSearchParams,
  updateRoute: (values: Record<string, string | null>) => void,
) {
  const { t } = useTranslation();
  const source = params.get("source") || "default";
  const pins = useFleetPins(source);
  const query = params.get("q") ?? "";
  const sort = sortModes.find((item) => item === params.get("sort")) ?? "name";
  const { snapshot, error, refresh, reload, sources, manual } =
    useFleetSnapshot(
      source,
      t("fleetMonitor.readError", "Could not read machine status."),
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

  return {
    source,
    query,
    sort,
    pins,
    snapshot,
    error,
    refresh,
    reload,
    manual,
    metrics,
    labels,
    connectionLabels,
    samplingLabels,
    sourceNames,
    alertLabels,
    machines,
    alarms,
    machinesById,
    activeAlarms,
    localName,
    visible,
    showEmpty,
    sidebarMachines,
    sourceSelect,
  };
}
