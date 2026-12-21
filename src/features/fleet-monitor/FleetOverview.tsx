import { Monitor, TriangleAlert, Wifi, WifiOff } from "lucide-react";
import { useTranslation } from "react-i18next";

const overviewStatuses = ["all", "online", "attention", "offline"] as const;
const overviewIcons = {
  all: Monitor,
  online: Wifi,
  attention: TriangleAlert,
  offline: WifiOff,
};

type Status = (typeof overviewStatuses)[number];

export function FleetOverview({
  counts,
  labels,
}: {
  counts: Record<Status, number>;
  labels: Record<Status, string>;
}) {
  const { t } = useTranslation();
  return (
    <section
      className="app-panel px-4 py-3"
      aria-label={t("fleetMonitor.overview", "Monitor overview")}
    >
      <h2 className="sr-only">
        {t("fleetMonitor.overview", "Monitor overview")}
      </h2>
      <dl className="fleet-overview-counts grid gap-y-3">
        {overviewStatuses.map((value) => {
          const Icon = overviewIcons[value];
          const tone =
            counts[value] && value === "attention"
              ? "text-warning"
              : counts[value] && value === "online"
                ? "text-success"
                : "text-muted";
          return (
            <div
              key={value}
              className="flex min-w-0 flex-wrap items-center gap-x-2"
            >
              <dt className="flex items-center gap-1.5 text-xs text-muted">
                <Icon aria-hidden="true" size={15} className={tone} />
                {labels[value]}
              </dt>
              <dd className="text-lg font-semibold tabular-nums">
                {counts[value]}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
