import { ArrowDown, ArrowUp } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "../../utils";
import { groupLocalPorts, type PortSort } from "./portGroups";
import { addressScope, endpointLabel, type LocalPort } from "./portsApi";

const columns = [
  "endpoint",
  "protocol",
  "process",
  "cpu",
  "memory",
  "connections",
  "actions",
] as const;
const cell = "px-3 py-2";
const numberCell = `${cell} whitespace-nowrap text-right font-mono tabular-nums`;

function uptime(seconds: number, locale?: string) {
  const units = [
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
    ["second", 1],
  ] as const;
  const index = units.findIndex(([, length]) => seconds >= length);
  const [unit, length] = units[index < 0 ? units.length - 1 : index];
  const format = (value: number, unit: string) =>
    Intl.NumberFormat(locale, {
      style: "unit",
      unit,
      unitDisplay: "narrow",
    }).format(value);
  const leading = format(Math.floor(seconds / length), unit);
  const next = units[index + 1];
  if (!next || index < 0 || unit === "minute") return leading;
  const remainder = Math.floor((seconds % length) / next[1]);
  return remainder ? `${leading} ${format(remainder, next[0])}` : leading;
}

export function PortList({
  ports,
  sort,
  setSort,
  loading,
  error,
  searching,
  onStop,
}: {
  ports: LocalPort[];
  sort: PortSort;
  setSort: (value: PortSort) => void;
  loading: boolean;
  error: boolean;
  searching: boolean;
  onStop: (row: LocalPort) => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n?.language;
  const groups = groupLocalPorts(ports, sort);
  const percent = new Intl.NumberFormat(locale, {
    style: "percent",
    maximumFractionDigits: 1,
  });
  const bytes = (value?: number | null) => {
    if (value == null) return "—";
    const divisor =
      value >= 1024 ** 3 ? 1024 ** 3 : value >= 1024 ** 2 ? 1024 ** 2 : 1024;
    return Intl.NumberFormat(locale, {
      style: "unit",
      unit:
        divisor === 1024 ** 3
          ? "gigabyte"
          : divisor === 1024 ** 2
            ? "megabyte"
            : "kilobyte",
      maximumFractionDigits: 1,
    }).format(value / divisor);
  };
  const cpu = (value?: number | null) =>
    value == null ? "—" : percent.format(value / 100);
  return (
    <div className="app-panel min-h-0 overflow-auto" aria-busy={loading}>
      <table className="w-full text-left text-sm">
        <caption className="sr-only">{t("ports.title")}</caption>
        <thead className="sticky top-0 z-10 bg-surface text-xs text-muted">
          <tr>
            {columns.map((column) => {
              const sorted = column === sort;
              const sortable =
                column === "endpoint" ||
                column === "cpu" ||
                column === "memory";
              const Ascending = column === "endpoint" ? ArrowUp : ArrowDown;
              return (
                <th
                  className={cn(
                    cell,
                    "whitespace-nowrap font-medium",
                    ["cpu", "memory", "connections"].includes(column) &&
                      "text-right",
                  )}
                  scope="col"
                  key={column}
                  aria-sort={
                    sorted
                      ? column === "endpoint"
                        ? "ascending"
                        : "descending"
                      : undefined
                  }
                >
                  {sortable ? (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 rounded text-left hover:text-primary focus-visible:ring-2 focus-visible:ring-accent"
                      onClick={() => setSort(column)}
                    >
                      {t(`ports.${column}`)}
                      {sorted && <Ascending size={12} aria-hidden />}
                    </button>
                  ) : (
                    t(`ports.${column}`)
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        {groups.map((group) => (
          <tbody
            key={group.id}
            aria-label={group.name || t("ports.unknownProcess")}
          >
            <tr className="border-t border-border bg-bg-secondary">
              <th
                scope="rowgroup"
                colSpan={3}
                className={cn(cell, "font-medium text-primary")}
              >
                <span title={group.path ?? undefined}>
                  {group.name || t("ports.unknownProcess")}
                </span>
                <span className="ml-2 text-xs font-normal text-muted">
                  {t("ports.groupCount", { count: group.endpointCount })}
                </span>
              </th>
              <td className={cn(numberCell, "text-secondary")}>
                {cpu(group.cpu)}
              </td>
              <td className={cn(numberCell, "text-secondary")}>
                {bytes(group.memory)}
              </td>
              <td colSpan={2} />
            </tr>
            {group.processes.flatMap(({ owner, endpoints }) =>
              endpoints.map((row, index) => (
                <tr
                  className="border-t border-border-subtle hover:bg-surface-hover"
                  key={`${row.pid}:${row.protocol}:${endpointLabel(row)}`}
                >
                  <td className={cell}>
                    <span className="block break-all font-mono text-primary">
                      {endpointLabel(row)}
                    </span>
                    <span
                      className={cn(
                        "text-xs",
                        addressScope(row.address) === "allInterfaces"
                          ? "text-warning"
                          : "text-muted",
                      )}
                    >
                      {t(`ports.${addressScope(row.address)}`)}
                    </span>
                  </td>
                  <td className={cn(cell, "text-xs uppercase text-muted")}>
                    {row.protocol}
                  </td>
                  {index === 0 && (
                    <>
                      <td
                        rowSpan={endpoints.length}
                        className={cn(cell, "min-w-40 align-top")}
                      >
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <span className="break-all text-primary">
                            {owner.process || t("ports.unknownProcess")}
                          </span>
                          <span className="font-mono text-xs text-muted">
                            PID {owner.pid}
                          </span>
                          {owner.uptime_seconds != null && (
                            <span className="text-xs text-muted">
                              {t("ports.uptime", {
                                duration: uptime(owner.uptime_seconds, locale),
                              })}
                            </span>
                          )}
                        </div>
                        <div className="max-w-[min(34vw,32rem)]">
                          {owner.directory && (
                            <p
                              className="truncate text-xs text-secondary"
                              title={owner.directory}
                            >
                              <span className="sr-only">
                                {t("ports.directory")}{" "}
                              </span>
                              {owner.directory}
                            </p>
                          )}
                          {owner.executable && (
                            <p
                              className="truncate font-mono text-xs text-muted"
                              title={owner.executable}
                            >
                              <span className="sr-only">
                                {t("ports.executable")}{" "}
                              </span>
                              {owner.executable}
                            </p>
                          )}
                        </div>
                      </td>
                      <td
                        rowSpan={endpoints.length}
                        className={cn(numberCell, "align-top")}
                      >
                        {cpu(owner.cpu_percent)}
                      </td>
                      <td
                        rowSpan={endpoints.length}
                        className={cn(numberCell, "align-top")}
                      >
                        {bytes(owner.memory_bytes)}
                      </td>
                    </>
                  )}
                  <td className={numberCell}>{row.connections ?? "—"}</td>
                  <td className={cell}>
                    <button
                      className="app-button-ghost whitespace-nowrap text-danger"
                      type="button"
                      disabled={!row.can_stop || loading || error}
                      title={t(row.can_stop ? "ports.stop" : "ports.protected")}
                      aria-label={t("ports.stopEndpoint", {
                        endpoint: endpointLabel(row),
                      })}
                      onClick={() => onStop(row)}
                    >
                      {t("ports.stop")}
                    </button>
                  </td>
                </tr>
              )),
            )}
          </tbody>
        ))}
        {!groups.length && (
          <tbody>
            <tr>
              <td
                colSpan={columns.length}
                className="px-3 py-9 text-center text-sm text-muted"
              >
                {t(
                  loading
                    ? "common.loading"
                    : error
                      ? "ports.unavailable"
                      : searching
                        ? "ports.noMatches"
                        : "ports.empty",
                )}
              </td>
            </tr>
          </tbody>
        )}
      </table>
    </div>
  );
}
