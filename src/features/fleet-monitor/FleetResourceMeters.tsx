import { Cpu, HardDrive, MemoryStick } from "lucide-react";
import { useTranslation } from "react-i18next";
import { diskCapacity, loadPercent } from "../../lib/systemLoad";
import type { FleetMachine } from "./api";
import { availableCapacity } from "./capacity";
import type { formatPercent } from "./format";
import { metricKeys, type MetricKey } from "./timeline";

const icons = {
  cpu_percent: Cpu,
  memory_percent: MemoryStick,
  disk_percent: HardDrive,
};

export function FleetResourceMeters({
  machine,
  metrics,
  percent,
}: {
  machine: FleetMachine;
  metrics: Record<MetricKey, string>;
  percent: ReturnType<typeof formatPercent>;
}) {
  const { t } = useTranslation();
  const { sample } = machine;
  const fresh = machine.connection === "online" && machine.sampling === "fresh";
  const free = availableCapacity(sample);
  return (
    <div
      className="fleet-resources"
      role="group"
      aria-label={t("fleetMonitor.metrics")}
    >
      {metricKeys.map((key) => {
        const Icon = icons[key];
        const value = loadPercent(sample?.[key]);
        const display = percent(value);
        const label = metrics[key];
        return (
          <div
            key={key}
            className="fleet-meter min-w-0 tabular-nums"
            data-metric={key}
            data-live={fresh}
            title={
              key === "disk_percent" ? t("fleetMonitor.diskScope") : undefined
            }
          >
            <div className="fleet-resource-label flex items-center gap-1.5 text-secondary">
              <Icon size={15} aria-hidden="true" />
              {label}
            </div>
            {value === null ? (
              <span className="fleet-missing text-muted">—</span>
            ) : (
              <div
                className="fleet-reading"
                role="meter"
                aria-label={label}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={value}
                aria-valuetext={display}
              >
                <span className={fresh ? "font-semibold" : "text-muted"}>
                  {display}
                </span>
                <span className="fleet-scale" aria-hidden="true">
                  <span style={{ width: value + "%" }} />
                </span>
              </div>
            )}
            <ResourceDetail metric={key} machine={machine} free={free[key]} />
          </div>
        );
      })}
    </div>
  );
}

function ResourceDetail({
  metric,
  machine,
  free,
}: {
  metric: MetricKey;
  machine: FleetMachine;
  free: string | null;
}) {
  const { t } = useTranslation();
  if (metric === "cpu_percent") {
    const { logical, physical } = machine.cpu_topology ?? {};
    return (
      <div className="fleet-resource-detail">
        {!!logical && (
          <span>{t("fleetMonitor.logicalCores", { count: logical })}</span>
        )}
        {!!physical && (
          <span>{t("fleetMonitor.physicalCores", { count: physical })}</span>
        )}
      </div>
    );
  }
  const { sample } = machine;
  const disk = metric === "disk_percent";
  const used = diskCapacity(
    disk ? sample?.disk_used_bytes : sample?.memory_used_bytes,
  );
  const total = diskCapacity(
    disk ? sample?.disk_total_bytes : sample?.memory_total_bytes,
  );
  const pressure = !disk && sample?.memory_pressure;
  return (
    <div className="fleet-resource-detail">
      {free && (
        <span>{t("fleetMonitor.availableCapacity", { available: free })}</span>
      )}
      {used && total && (
        <span>
          {t(
            disk ? "fleetMonitor.diskCapacity" : "fleetMonitor.memoryCapacity",
            { used, total },
          )}
        </span>
      )}
      {pressure && pressure !== "normal" && (
        <span className="text-warning">
          {t(
            pressure === "critical"
              ? "fleetMonitor.memoryPressureCritical"
              : "fleetMonitor.memoryPressureWarning",
          )}
        </span>
      )}
    </div>
  );
}
