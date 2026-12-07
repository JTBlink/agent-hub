import { Bell } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { FleetAlert, FleetMachine } from "./api";
import { formatPercent, machineName } from "./format";
import { metricKeys, metricSegments, type MetricKey } from "./timeline";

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

export function FleetMachineRows({
  visible,
  machineId,
  selectMachine,
  connectionLabels,
  samplingLabels,
  activeAlarms,
  metrics,
}: {
  visible: FleetMachine[];
  machineId: string | null;
  selectMachine: (id: string) => void;
  connectionLabels: Record<FleetMachine["connection"], string>;
  samplingLabels: Record<FleetMachine["sampling"], string>;
  activeAlarms: ReadonlySet<string>;
  metrics: Record<MetricKey, string>;
}) {
  const { t, i18n } = useTranslation();
  const localName = t("fleetMonitor.local", "This machine");
  const date = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: "short",
    timeStyle: "medium",
  });
  const percent = formatPercent(i18n.language);
  return visible.length ? (
    <div className="overflow-x-auto border-t border-border-subtle">
      <table className="w-full min-w-[31rem] text-left text-xs">
        <thead className="border-b border-border-subtle text-muted">
          <tr>
            <th scope="col" className="px-3 py-2">
              {t("fleetMonitor.machine", "Machine")}
            </th>
            <th scope="col" className="px-2 py-2">
              {t("fleetMonitor.status", "Status")}
            </th>
            {metricKeys.map((key) => (
              <th key={key} scope="col" className="px-2 py-2 text-right">
                {metrics[key]}
              </th>
            ))}
            <th scope="col" className="px-3 py-2 text-right">
              {t("fleetMonitor.lastSample", "Last sample")}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border-subtle">
          {visible.map((machine) => (
            <tr
              key={machine.id}
              className={
                machine.id === machineId ? "bg-surface-active" : undefined
              }
            >
              <th scope="row" className="px-3 py-2 font-medium">
                <button
                  type="button"
                  className="app-button-ghost -ml-1 max-w-40 truncate text-left"
                  aria-pressed={machine.id === machineId}
                  title={machineName(machine, localName)}
                  onClick={() => selectMachine(machine.id)}
                >
                  {machineName(machine, localName)}
                </button>
              </th>
              <td className="whitespace-nowrap px-2 py-2">
                <span
                  className={
                    machine.connection === "online"
                      ? "text-success"
                      : "text-muted"
                  }
                >
                  {connectionLabels[machine.connection]}
                </span>
                {activeAlarms.has(machine.id) && (
                  <span
                    className="ml-1 text-warning"
                    aria-label={t("fleetMonitor.attention", "Needs attention")}
                  >
                    ●
                  </span>
                )}
                <span className="block text-muted">
                  {samplingLabels[machine.sampling]}
                </span>
              </td>
              {metricKeys.map((key) => (
                <td
                  key={key}
                  className={`whitespace-nowrap px-2 py-2 text-right tabular-nums ${machine.sampling !== "fresh" ? "text-muted" : ""}`}
                >
                  <span className="inline-flex items-center gap-2">
                    <MachineSparkline machine={machine} metric={key} />
                    <span>{percent(machine.sample?.[key])}</span>
                  </span>
                </td>
              ))}
              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-muted">
                {machine.sample ? (
                  <time dateTime={new Date(machine.sample.at).toISOString()}>
                    {date.format(machine.sample.at)}
                  </time>
                ) : (
                  "—"
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <p className="border-t border-border-subtle p-3 text-sm text-muted">
      {t("fleetMonitor.noMachines", "No matching machines.")}
    </p>
  );
}

function MachineSparkline({
  machine,
  metric,
}: {
  machine: FleetMachine;
  metric: MetricKey;
}) {
  const range = 30 * 60_000;
  const end = Math.max(
    machine.observed_at,
    machine.history.at(-1)?.at ?? 0,
    machine.sample?.at ?? 0,
  );
  const segments = metricSegments(
    machine.history,
    metric,
    end - range,
    end,
  ).filter((points) => points.length > 1);
  if (!segments.length) return null;
  return (
    <svg
      viewBox="0 0 36 12"
      className="h-3 w-9 shrink-0 text-accent"
      aria-hidden="true"
    >
      {segments.map((points) => (
        <polyline
          key={points[0].at}
          points={points
            .map(
              ({ at, value }) =>
                `${(36 * (at - end + range)) / range},${12 * (1 - value / 100)}`,
            )
            .join(" ")}
          fill="none"
          stroke="currentColor"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}
