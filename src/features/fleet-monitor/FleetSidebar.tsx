import { FleetPin } from "./FleetPin";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { HerdrMachineSidebarControls } from "@app/herdr";
import type { MachineListItem } from "../../components/MachineList";
import { MachineSidebarList } from "../../components/MachineSidebarList";
import {
  FleetMachineFilters,
  type MachineFilters,
} from "./FleetMachineFilters";

interface SidebarProps extends MachineFilters {
  source: string;
  sourceSelect: ReactNode;
  machines: MachineListItem[];
  machineId: string | null;
  selectMachine: (id: string | null) => void;
  loaded: boolean;
  refresh: () => void;
}

export function FleetSidebar({
  source,
  sourceSelect,
  machines,
  machineId,
  selectMachine,
  loaded,
  query,
  sort,
  metrics,
  updateRoute,
  refresh,
}: SidebarProps) {
  const { t } = useTranslation();
  return (
    <aside className="flex min-h-0 flex-1 flex-col">
      <nav
        aria-label={t("fleetMonitor.title", "Fleet monitor")}
        className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-2"
      >
        <h2 className="px-2 py-1 text-xs font-semibold text-secondary">
          {t("fleetMonitor.targetMachines", "Target machines")}
        </h2>
        <div className="px-2 pb-1">
          <FleetMachineFilters
            query={query}
            sort={sort}
            metrics={metrics}
            updateRoute={updateRoute}
          />
        </div>
        <MachineSidebarList
          machines={machines}
          selectedId={machineId}
          onSelect={selectMachine}
          source={<div className="px-2">{sourceSelect}</div>}
          loaded={loaded}
          renderRow={(machine, button) =>
            machine.local ? (
              button
            ) : (
              <div className="flex min-w-0 items-center">
                {button}
                <FleetPin id={machine.id} name={machine.name} />
              </div>
            )
          }
        />
      </nav>
      <HerdrMachineSidebarControls
        session={source}
        selectedId={machineId}
        onSelect={selectMachine}
        onMachinesChanged={refresh}
      />
    </aside>
  );
}
