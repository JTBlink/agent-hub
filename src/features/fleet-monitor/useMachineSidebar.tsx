import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { MachineListItem } from "../../components/MachineList";
import {
  FleetMachineFilters,
  type MachineFilters,
} from "./FleetMachineFilters";
import { compareMachineNames } from "../../lib/machineOrder";
import { sortMachines, sortModes } from "./filters";
import { machineSearchText } from "./format";
import { fleetMachineIndex, metricLabels } from "./machineIndex";
import { useFleetSnapshot } from "./useFleetSnapshot";

// Keep inventory membership and execution guards independent of monitoring availability.
export function useMachineSidebar<T extends MachineListItem>(
  source: string,
  entries: T[],
) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<MachineFilters["sort"]>("name");
  const search = query.trim().toLowerCase();
  const needsSnapshot = sort !== "name" || !!search;
  const { snapshot, error } = useFleetSnapshot(
    source,
    t("fleetMonitor.readError"),
    needsSnapshot ? "cached" : "off",
  );
  const { machinesById, activeAlarms } = fleetMachineIndex(
    needsSnapshot ? snapshot : undefined,
    t,
  );
  const compare = sortMachines(sort, activeAlarms);
  function data(entry: T & { connection?: "online" | "offline" | "unknown" }) {
    return (
      machinesById.get(entry.id) ?? {
        id: entry.id,
        name: entry.name,
        local: entry.local,
        connection:
          entry.connection ??
          (entry.online ? ("online" as const) : ("offline" as const)),
        sample: null,
      }
    );
  }
  const visible = entries
    .filter((entry) => {
      if (
        !search ||
        [entry.name, entry.description].join(" ").toLowerCase().includes(search)
      )
        return true;
      const machine = machinesById.get(entry.id);
      return (
        machine &&
        machineSearchText(machine, t("fleetMonitor.local")).includes(search)
      );
    })
    .sort(
      sort === "name"
        ? compareMachineNames
        : (a, b) => compare(data(a), data(b)),
    );
  const controls = (
    <FleetMachineFilters
      query={query}
      sort={sort}
      metrics={metricLabels(t)}
      updateRoute={(values) => {
        if ("q" in values) setQuery(values.q ?? "");
        if ("sort" in values)
          setSort(sortModes.find((item) => item === values.sort) ?? "name");
      }}
    />
  );
  let notice: string | undefined;
  if (needsSnapshot) {
    if (error || snapshot?.error) notice = t("fleetMonitor.readError");
    else if (!snapshot) notice = t("common.loading");
    else if (!snapshot.loaded)
      notice = snapshot.refreshing
        ? t("fleetMonitor.samplingPending")
        : t("fleetMonitor.samplingUnavailable");
    else {
      // Inventory can be ready before the first successful remote probe.
      for (const { id } of entries) {
        const machine = machinesById.get(id);
        if (machine?.connection !== "online" || machine.sample) continue;
        if (machine.sampling === "pending") {
          notice = t("fleetMonitor.samplingPending");
          break;
        }
        if (machine.sampling === "unavailable")
          notice = t("fleetMonitor.samplingUnavailable");
      }
    }
  }
  return { controls, visible, notice };
}
