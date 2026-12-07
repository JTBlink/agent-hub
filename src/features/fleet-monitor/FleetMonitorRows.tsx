import { Bell } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { FleetAlert } from "./api";
import { formatPercent } from "./format";

export function FleetAlertRows({
  visibleAlarms,
  openAlert,
  canLocate,
  sources,
  alertLabels,
}: {
  visibleAlarms: FleetAlert[];
  openAlert: (alert: FleetAlert) => void;
  canLocate: (alert: FleetAlert) => boolean;
  sources: ReadonlyMap<string, string>;
  alertLabels: Record<FleetAlert["kind"], string>;
}) {
  const { t, i18n } = useTranslation();
  const localName = t("fleetMonitor.local", "This machine");
  const date = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: "short",
    timeStyle: "medium",
  });
  const percent = formatPercent(i18n.language);
  return visibleAlarms.length ? (
    <ul className="divide-y divide-border-subtle border-t border-border-subtle">
      {visibleAlarms.map((alert) => {
        const name = alert.session ? alert.machine_name : localName;
        const source = alert.session
          ? (sources.get(alert.session) ?? alert.session)
          : null;
        return (
          <li key={alert.id}>
            <button
              type="button"
              className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-surface-hover"
              disabled={!canLocate(alert) && alert.read}
              onClick={() => openAlert(alert)}
            >
              <Bell
                size={16}
                aria-hidden="true"
                className={
                  alert.read ? "mt-0.5 text-muted" : "mt-0.5 text-warning"
                }
              />
              <span className="min-w-0 flex-1 break-words">
                <span className="block text-sm font-medium">
                  {alertLabels[alert.kind]}
                </span>
                <span className="block text-xs text-muted">
                  {[
                    name,
                    source,
                    alert.resolved_at === null
                      ? t("fleetMonitor.activeAlert", "Active")
                      : t("fleetMonitor.resolvedAlert", "Resolved"),
                    alert.peak_percent != null
                      ? percent(alert.peak_percent)
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <time
                dateTime={new Date(alert.started_at).toISOString()}
                className="text-right text-xs tabular-nums text-muted"
              >
                {date.format(alert.started_at)}
              </time>
            </button>
          </li>
        );
      })}
    </ul>
  ) : (
    <p className="border-t border-border-subtle p-3 text-sm text-muted">
      {t("fleetMonitor.noAlerts", "No matching alerts.")}
    </p>
  );
}
