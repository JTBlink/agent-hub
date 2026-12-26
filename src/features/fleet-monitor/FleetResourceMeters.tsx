import { Cpu, HardDrive, MemoryStick } from "lucide-react";
import { useTranslation } from "react-i18next";
import { diskCapacity, loadPercent } from "../../lib/systemLoad";
import type { FleetMachine } from "./api";
import { DiskVolumes, VolumePath } from "./DiskVolumes";
import { availableCapacity, validVolume, volumePercent } from "./capacity";
import type { formatPercent } from "./format";
import { ResourceChart } from "./ResourceChart";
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
  const volumes = machine.volumes?.filter(validVolume) ?? [];
  const single = volumes.length === 1 ? volumes[0] : undefined;
  const free = availableCapacity(sample);
  return (
    <div
      className="fleet-resources"
      data-multiple={volumes.length > 1}
      role="group"
      aria-label={t("fleetMonitor.metrics")}
    >
      {metricKeys.map((key) => {
        if (key === "disk_percent" && volumes.length > 1)
          return (
            <DiskVolumes
              key={key}
              volumes={volumes}
              percent={percent}
              fresh={fresh}
            />
          );
        const volume = key === "disk_percent" ? single : undefined;
        const Icon = icons[key];
        const value = volume
          ? volumePercent(volume)
          : loadPercent(sample?.[key]);
        const display = percent(value);
        const label = volume ? metrics[key] + " " + volume.mount : metrics[key];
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
            <div className="fleet-resource-label flex min-w-0 items-center gap-1.5 text-secondary">
              <Icon size={15} className="shrink-0" aria-hidden="true" />
              {volume ? (
                <>
                  {metrics[key]}
                  <VolumePath mount={volume.mount} compact />
                </>
              ) : (
                <span className="truncate" title={label}>
                  {label}
                </span>
              )}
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
                <ResourceChart metric={key} value={value} />
                <span className={fresh ? "font-semibold" : "text-muted"}>
                  {display}
                </span>
              </div>
            )}
            <ResourceDetail
              metric={key}
              machine={machine}
              free={volume ? diskCapacity(volume.available_bytes) : free[key]}
              volume={volume}
            />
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
  volume,
}: {
  metric: MetricKey;
  machine: FleetMachine;
  free: string | null;
  volume?: import("./api").FleetVolume;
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
    volume
      ? volume.total_bytes - volume.available_bytes
      : disk
        ? sample?.disk_used_bytes
        : sample?.memory_used_bytes,
  );
  const total = diskCapacity(
    volume
      ? volume.total_bytes
      : disk
        ? sample?.disk_total_bytes
        : sample?.memory_total_bytes,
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
