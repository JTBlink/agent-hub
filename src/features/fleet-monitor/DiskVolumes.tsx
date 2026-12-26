import { HardDrive } from "lucide-react";
import { useTranslation } from "react-i18next";
import { CopyTextButton } from "../../components/CopyTextButton";
import { diskCapacity } from "../../lib/systemLoad";
import type { FleetVolume } from "./api";
import { volumePercent } from "./capacity";
import type { formatPercent } from "./format";
import { ResourceChart } from "./ResourceChart";

export function DiskVolumes({
  volumes,
  percent,
  fresh,
}: {
  volumes: FleetVolume[];
  percent: ReturnType<typeof formatPercent>;
  fresh: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div
      className="fleet-meter fleet-volumes min-w-0 tabular-nums"
      data-metric="disk_percent"
      data-live={fresh}
    >
      <table
        className="w-full table-fixed text-left text-xs"
        aria-label={t("fleetMonitor.volume")}
      >
        <thead>
          <tr className="text-muted">
            <th scope="col" title={t("fleetMonitor.diskScope")}>
              <div className="fleet-resource-label flex items-center gap-1 text-secondary">
                <HardDrive size={15} aria-hidden="true" />
                {t("fleetMonitor.volume")}
              </div>
            </th>
            <th scope="col">{t("fleetMonitor.volumeUsage")}</th>
            <th scope="col">{t("fleetMonitor.volumeAvailable")}</th>
            <th scope="col">{t("fleetMonitor.volumeTotal")}</th>
          </tr>
        </thead>
        <tbody>
          {volumes.map((volume) => {
            const value = volumePercent(volume);
            const label = percent(value);
            return (
              <tr
                key={volume.mount}
                className={fresh ? "text-secondary" : "text-muted"}
              >
                <th scope="row" className="select-text break-words font-medium">
                  <VolumePath mount={volume.mount} />
                </th>
                <td>
                  <div
                    className="fleet-volume-usage"
                    role="meter"
                    aria-label={volume.mount}
                    aria-valuenow={value}
                    aria-valuetext={label}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <span>{label}</span>
                    <ResourceChart metric="disk_percent" value={value} />
                  </div>
                </td>
                <td className={fresh ? "text-primary font-semibold" : ""}>
                  {diskCapacity(volume.available_bytes)}
                </td>
                <td>{diskCapacity(volume.total_bytes)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function VolumePath({
  mount,
  compact = false,
}: {
  mount: string;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <CopyTextButton
      text={mount}
      label={`${t("common.copyPath")} ${mount}`}
      copiedMessage={t("common.pathCopied")}
      className="min-w-0 max-w-full shrink cursor-pointer p-0 text-left text-inherit hover:text-accent hover:underline"
    >
      <bdi className={compact ? "truncate" : "min-w-0 break-words"}>
        {mount}
      </bdi>
    </CopyTextButton>
  );
}
