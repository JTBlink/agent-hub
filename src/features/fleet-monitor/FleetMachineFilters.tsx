import { ArrowDownWideNarrow } from "lucide-react";
import { useTranslation } from "react-i18next";
import { MachineSearch } from "../../components/MachineSidebarList";
import { ThemedSelect } from "../../components/ThemedSelect";
import { sortModes } from "./filters";
import type { MetricKey } from "./timeline";

export interface MachineFilters {
  query: string;
  sort: (typeof sortModes)[number];
  metrics: Record<MetricKey, string>;
  updateRoute: (values: Record<string, string | null>) => void;
}

export function FleetMachineFilters({
  query,
  sort,
  metrics,
  updateRoute,
}: MachineFilters) {
  const { t } = useTranslation();
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <MachineSearch
        query={query}
        onChange={(q) => updateRoute({ q: q || null, machine: null })}
      />
      <ThemedSelect
        aria-label={t("fleetMonitor.sort")}
        title={
          sort === "name" || sort === "attention"
            ? t("fleetMonitor.sort")
            : sort === "disk_percent"
              ? t("fleetMonitor.sortByDisk")
              : t("fleetMonitor.sortByUsage", { metric: metrics[sort] })
        }
        leadingIcon={<ArrowDownWideNarrow size={14} aria-hidden="true" />}
        value={sort}
        fitContent
        onChange={(event) =>
          updateRoute({
            sort: event.target.value === "name" ? null : event.target.value,
          })
        }
      >
        {sortModes.map((item) => (
          <option key={item} value={item}>
            {item === "name"
              ? t("fleetMonitor.sortByName")
              : item === "attention"
                ? t("fleetMonitor.attention")
                : metrics[item]}
          </option>
        ))}
      </ThemedSelect>
    </div>
  );
}
