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
  const { snapshot } = useFleetSnapshot(
    source,
    t("fleetMonitor.readError"),
    sort !== "name" || !!search,
  );
  const { machinesById, activeAlarms } = fleetMachineIndex(
    sort === "name" && !search ? undefined : snapshot,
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
  return { controls, visible };
}
