import { ArrowDownWideNarrow, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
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
      <label className="relative min-w-0 flex-1 basis-28">
        <Search
          size={14}
          aria-hidden="true"
          className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-muted"
        />
        <input
          type="search"
          className="app-input w-full pl-7"
          value={query}
          onChange={(event) =>
            updateRoute({ q: event.target.value || null, machine: null })
          }
          aria-label={t("fleetMonitor.searchMachines")}
          placeholder={t("fleetMonitor.searchMachines")}
        />
      </label>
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
