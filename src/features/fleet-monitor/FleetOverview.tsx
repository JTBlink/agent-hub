import { useEffect, useRef } from "react";
import {
  ArrowDown,
  ArrowDownUp,
  ArrowUpRight,
  LoaderCircle,
  SquareTerminal,
  ChevronDown,
  Layers,
  Search,
  TriangleAlert,
  Wifi,
  WifiOff,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { loadPercent } from "../../lib/systemLoad";
import type { FleetMachine } from "./api";
import { FleetMachineDetails } from "./FleetMachineDetails";
import { formatPercent, machineName } from "./format";
import { useFleetTerminal } from "./useFleetTerminal";
import { metricKeys, type MetricKey } from "./timeline";
import { statuses } from "./filters";
import { availableCapacity } from "./capacity";

const icons = {
  all: Layers,
  online: Wifi,
  attention: TriangleAlert,
  offline: WifiOff,
};
type Status = (typeof statuses)[number];
interface OverviewProps {
  machines: FleetMachine[];
  source: string;
  counts: Record<Status, number>;
  labels: Record<Status | "unknown", string>;
  samplingLabels: Record<FleetMachine["sampling"], string>;
  metrics: Record<MetricKey, string>;
  alarms: ReadonlyMap<string, string[]>;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  view: Status;
  query: string;
  sort: MetricKey | "attention";
  updateRoute: (values: Record<string, string | null>) => void;
  showEmpty: boolean;
}

export function FleetOverview(props: OverviewProps) {
  const { t, i18n } = useTranslation();
  const { machines, labels, metrics, view, query, updateRoute } = props;
  const percent = formatPercent(i18n.language);
  const terminal = useFleetTerminal(props.source);
  const time = new Intl.DateTimeFormat(i18n.language, { timeStyle: "medium" });
  return (
    <section
      className="app-panel min-w-0"
      aria-label={t("fleetMonitor.overview")}
    >
      <OverviewFilters {...props} />
      {machines.length ? (
        <>
          <OverviewHeader {...props} />
          <ul className="divide-y divide-border-subtle">
            {machines.map((machine) => (
              <MachineRow
                key={JSON.stringify([props.source, machine.id])}
                machine={machine}
                terminal={terminal}
                source={props.source}
                metrics={metrics}
                percent={percent}
                time={time}
                connection={labels[machine.connection]}
                sampling={props.samplingLabels[machine.sampling]}
                reasons={props.alarms.get(machine.id)}
                selected={props.selectedId === machine.id}
                onSelect={props.onSelect}
              />
            ))}
          </ul>
        </>
      ) : (
        props.showEmpty && (
          <div className="flex flex-wrap items-center justify-center gap-2 border-t border-border-subtle p-6 text-sm text-muted">
            {t("fleetMonitor.noMachines")}
            {(query || view !== "all") && (
              <button
                type="button"
                className="app-button-secondary"
                onClick={() =>
                  updateRoute({ view: null, q: null, machine: null })
                }
              >
                {t("fleetMonitor.clearFilters")}
              </button>
            )}
          </div>
        )
      )}
    </section>
  );
}

function OverviewFilters({
  counts,
  labels,
  view,
  query,
  updateRoute,
}: OverviewProps) {
  const { t } = useTranslation();
  return (
    <div className="fleet-filters">
      <div
        className="flex min-w-0 flex-wrap gap-x-1"
        role="group"
        aria-label={t("fleetMonitor.status")}
      >
        {statuses.map((status) => {
          const Icon = icons[status];
          const tone =
            counts[status] && status === "attention"
              ? "text-warning"
              : status === "online"
                ? "text-success"
                : "";
          return (
            <button
              type="button"
              key={status}
              aria-pressed={view === status}
              className="fleet-filter"
              onClick={() =>
                updateRoute({
                  view: status === "all" ? null : status,
                  machine: null,
                })
              }
            >
              <Icon size={15} className={tone} aria-hidden="true" />
              {labels[status]}
              <span className={tone}>{counts[status]}</span>
            </button>
          );
        })}
      </div>
      <label className="relative min-w-0">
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
    </div>
  );
}

function OverviewHeader({ labels, metrics, sort, updateRoute }: OverviewProps) {
  const { t } = useTranslation();
  return (
    <div className="fleet-grid fleet-head">
      <span>{t("fleetMonitor.machine")}</span>
      <span>{t("fleetMonitor.status")}</span>
      {metricKeys.map((key) => (
        <button
          key={key}
          type="button"
          className="flex items-center gap-1 hover:text-primary"
          title={
            sort === key
              ? labels.attention
              : t("fleetMonitor.sortByUsage", { metric: metrics[key] })
          }
          onClick={() => updateRoute({ sort: sort === key ? null : key })}
        >
          {metrics[key]}
          {sort === key ? (
            <ArrowDown
              size={13}
              className="text-accent"
              aria-label={t("fleetMonitor.sortByUsage", {
                metric: metrics[key],
              })}
            />
          ) : (
            <ArrowDownUp size={12} aria-hidden="true" />
          )}
        </button>
      ))}
    </div>
  );
}

type RowProps = Pick<OverviewProps, "source" | "metrics" | "onSelect"> & {
  machine: FleetMachine;
  terminal: ReturnType<typeof useFleetTerminal>;
  percent: ReturnType<typeof formatPercent>;
  time: Intl.DateTimeFormat;
  connection: string;
  sampling: string;
  reasons?: string[];
  selected: boolean;
};

function MachineRow({
  machine,
  source,
  terminal,
  metrics,
  percent,
  time,
  connection,
  sampling,
  reasons,
  selected,
  onSelect,
}: RowProps) {
  const { t } = useTranslation();
  const details = useRef<HTMLButtonElement>(null);
  const name = machineName(machine, t("fleetMonitor.local"));
  useEffect(() => {
    if (selected) details.current?.scrollIntoView?.({ block: "nearest" });
  }, [selected]);
  return (
    <li>
      <div className="fleet-grid fleet-row" data-selected={selected}>
        <TerminalButton machine={machine} name={name} terminal={terminal} />
        <MachineStatus
          machine={machine}
          connection={connection}
          sampling={sampling}
          time={time}
        />
        <ResourceMeters machine={machine} metrics={metrics} percent={percent} />
        <button
          type="button"
          ref={details}
          className="app-button-ghost fleet-disclosure"
          aria-expanded={selected}
          aria-label={t("fleetMonitor.machineDetails", { machine: name })}
          title={t("fleetMonitor.machineDetails", { machine: name })}
          onClick={() => onSelect(selected ? null : machine.id)}
        >
          <ChevronDown
            size={16}
            aria-hidden="true"
            className={selected ? "rotate-180" : ""}
          />
        </button>
        {terminal.failed === machine.id && (
          <span className="col-span-full text-xs text-warning" role="alert">
            {t(
              machine.local
                ? "terminal.chooseProject"
                : "fleetMonitor.terminalError",
            )}
          </span>
        )}
        {reasons && (
          <span className="col-span-full flex items-center gap-1 text-xs text-warning">
            <TriangleAlert size={13} aria-hidden="true" />
            {reasons.join(" / ")}
          </span>
        )}
      </div>
      {selected && (
        <FleetMachineDetails
          machine={machine}
          source={source}
          metrics={metrics}
          connection={connection}
          sampling={sampling}
          close={() => {
            onSelect(null);
            details.current?.focus();
          }}
        />
      )}
    </li>
  );
}

function TerminalButton({
  machine,
  name,
  terminal,
}: Pick<RowProps, "machine" | "terminal"> & { name: string }) {
  const { t } = useTranslation();
  const online = machine.connection === "online";
  const opening = terminal.opening === machine.id;
  const openLabel = t("fleetMonitor.openTerminal", { machine: name });
  const platform = [machine.os, machine.arch].filter(Boolean).join(" · ");
  return (
    <button
      type="button"
      className="fleet-terminal flex min-w-0 items-center gap-2 rounded text-left disabled:cursor-not-allowed"
      disabled={!online || opening}
      aria-label={openLabel}
      aria-busy={opening}
      title={online ? openLabel : t("fleetMonitor.terminalOffline")}
      onClick={() => void terminal.open(machine)}
    >
      <span aria-hidden="true" className="fleet-terminal-icon">
        {opening ? (
          <LoaderCircle size={17} className="motion-safe:animate-spin" />
        ) : (
          <SquareTerminal size={17} />
        )}
      </span>
      <span className="min-w-0">
        <span className="flex items-center gap-1 font-semibold">
          <span className="truncate">{name}</span>
          {online && (
            <ArrowUpRight
              size={13}
              className="shrink-0 text-accent"
              aria-hidden="true"
            />
          )}
        </span>
        <span className="block truncate text-xs text-muted" title={platform}>
          {platform}
        </span>
      </span>
    </button>
  );
}

function MachineStatus({
  machine,
  connection,
  sampling,
  time,
}: Pick<RowProps, "machine" | "connection" | "sampling" | "time">) {
  const { t } = useTranslation();
  const online = machine.connection === "online";
  const fresh = online && machine.sampling === "fresh";
  const sample = machine.sample;
  return (
    <div className="fleet-status min-w-0 text-xs">
      <span className={online ? "text-success" : "text-muted"}>
        <span
          className="mr-1.5 inline-block size-1.5 rounded-full bg-current align-middle"
          aria-hidden="true"
        />
        {connection}
      </span>
      {!fresh && (online || sample) && (
        <span className="block text-warning">{sampling}</span>
      )}
      {sample && (
        <time
          className="block tabular-nums text-muted"
          dateTime={new Date(sample.at).toISOString()}
          title={
            t("fleetMonitor.lastSample") +
            " " +
            new Date(sample.at).toLocaleString()
          }
        >
          {time.format(sample.at)}
        </time>
      )}
    </div>
  );
}

function ResourceMeters({
  machine,
  metrics,
  percent,
}: Pick<RowProps, "machine" | "metrics" | "percent">) {
  const { t } = useTranslation();
  const { sample } = machine;
  const fresh = machine.connection === "online" && machine.sampling === "fresh";
  const free = availableCapacity(sample);
  return (
    <>
      {" "}
      {metricKeys.map((key) => {
        const value = loadPercent(sample?.[key]);
        return (
          <div
            key={key}
            className="fleet-meter min-w-0 tabular-nums"
            role="group"
            aria-label={metrics[key]}
            data-metric={key}
            data-live={fresh}
          >
            <span className="fleet-caption text-xs text-muted">
              {metrics[key]}
            </span>
            <div className="fleet-values flex flex-wrap items-baseline justify-between gap-x-1">
              <span className={fresh ? "font-semibold" : "text-muted"}>
                {percent(value)}
              </span>
              {free[key] && (
                <span className="text-xs text-secondary">
                  {t("fleetMonitor.availableCapacity", {
                    available: free[key],
                  })}
                </span>
              )}
            </div>
            <span className="fleet-track" aria-hidden="true">
              {value !== null && <span style={{ width: value + "%" }} />}
            </span>
          </div>
        );
      })}
    </>
  );
}
