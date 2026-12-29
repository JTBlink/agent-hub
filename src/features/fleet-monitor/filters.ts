import { compareMachineNames } from "../../lib/machineOrder";
import type { FleetMachine } from "./api";
import { diskUsage } from "./capacity";
import { metricKeys } from "./timeline";

export const sortModes = ["name", "attention", ...metricKeys] as const;
export const statuses = ["all", "online", "attention", "offline"] as const;

export function fleetView(value: string | null) {
  return statuses.find((status) => status === value) ?? "all";
}

type SortableMachine = Pick<
  FleetMachine,
  "id" | "name" | "local" | "connection" | "sample" | "volumes"
>;
export function sortMachines(
  mode: (typeof sortModes)[number],
  alarms: ReadonlyMap<string, readonly string[]>,
  pinned?: ReadonlySet<string>,
) {
  function usage(machine: SortableMachine) {
    if (mode === "disk_percent") return diskUsage(machine);
    if (mode === "name" || mode === "attention") return null;
    return machine.sample?.[mode];
  }
  return (a: SortableMachine, b: SortableMachine) => {
    if (a.local !== b.local) return a.local ? -1 : 1;
    if (pinned && pinned.has(a.id) !== pinned.has(b.id))
      return pinned.has(a.id) ? -1 : 1;
    if (mode === "attention") {
      const attention =
        Number(alarms.has(b.id)) - Number(alarms.has(a.id)) ||
        Number(b.connection === "offline") - Number(a.connection === "offline");
      if (attention) return attention;
    } else if (mode !== "name") {
      const diff = (usage(b) ?? -1) - (usage(a) ?? -1);
      if (diff) return diff;
    }
    return compareMachineNames(a, b);
  };
}
