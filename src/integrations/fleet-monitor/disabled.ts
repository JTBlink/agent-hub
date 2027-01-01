import { createElement, useState } from "react";
import type { MachineListItem } from "../../components/MachineList";
import { MachineSearch } from "../../components/MachineSidebarList";
import { compareMachineNames } from "../../lib/machineOrder";

import type { RouteObject } from "react-router-dom";

export const fleetMonitorRoutes: RouteObject[] = [];
export function fleetMonitorMachineUrl(
  _id: string,
  _source: string,
): string | undefined {
  void _id;
  void _source;
  return undefined;
}

export function useFleetMonitorActiveCount(): number {
  return 0;
}

export function useFleetMonitorActivityUrl(): undefined {
  return undefined;
}

export function useMachineSidebar<T extends MachineListItem>(
  _source: string,
  entries: T[],
) {
  const [query, setQuery] = useState("");
  const search = query.trim().toLowerCase();
  return {
    notice: undefined,
    controls: createElement(
      "div",
      { className: "flex" },
      createElement(MachineSearch, { query, onChange: setQuery }),
    ),
    visible: entries
      .filter((entry) =>
        [entry.name, entry.description]
          .join(" ")
          .toLowerCase()
          .includes(search),
      )
      .sort(compareMachineNames),
  };
}

export const automationMachines: React.ComponentType<{
  children: React.ReactNode;
  onPick?: () => void;
  reportMachine?: (name: string) => void;
}> | null = null;
