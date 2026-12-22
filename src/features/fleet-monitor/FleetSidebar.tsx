import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { HerdrMachineSidebarControls } from "@app/herdr";
import {
  MachineList,
  type MachineListItem,
} from "../../components/MachineList";
import { ThemedSelect } from "../../components/ThemedSelect";
import { sortModes } from "./filters";
import type { MetricKey } from "./timeline";

interface SidebarProps {
  source: string;
  sourceSelect: ReactNode;
  machines: MachineListItem[];
  machineId: string | null;
  selectMachine: (id: string | null) => void;
  loaded: boolean;
  query: string;
  sort: (typeof sortModes)[number];
  metrics: Record<MetricKey, string>;
  updateRoute: (values: Record<string, string | null>) => void;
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
        <SidebarFilters
          query={query}
          sort={sort}
          metrics={metrics}
          updateRoute={updateRoute}
        />
        <MachineList
          machines={machines.filter(({ local }) => local)}
          selectedId={machineId}
          onSelect={selectMachine}
          buttonClassName="applications-sidebar-item min-w-0 text-xs"
          currentPage
          renderRow={(_, { button }) => button}
        />
        <div className="px-2">{sourceSelect}</div>
        <MachineList
          machines={machines.filter(({ local }) => !local)}
          selectedId={machineId}
          onSelect={selectMachine}
          buttonClassName="applications-sidebar-item min-w-0 text-xs"
          currentPage
          renderRow={(_, { button }) => button}
        />
        {loaded && machines.length === 0 && (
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
    </aside>
  );
}

function SidebarFilters({
  query,
  sort,
  metrics,
  updateRoute,
}: Pick<SidebarProps, "query" | "sort" | "metrics" | "updateRoute">) {
  const { t } = useTranslation();
  return (
    <div className="flex min-w-0 flex-wrap gap-2 px-2 pb-1">
      <input
        type="search"
        className="app-input min-w-0 flex-1"
        value={query}
        onChange={(event) =>
          updateRoute({
            q: event.target.value || null,
            machine: null,
          })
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
              event.target.value === "attention" ? null : event.target.value,
          })
        }
      >
        {sortModes.map((item) => (
          <option key={item} value={item}>
            {item === "attention" ? t("fleetMonitor.attention") : metrics[item]}
          </option>
        ))}
      </ThemedSelect>
    </div>
  );
}
