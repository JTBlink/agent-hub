import { useContext, useEffect, useRef } from "react";
import {
  ArrowUpRight,
  LoaderCircle,
  SquareTerminal,
  Layers,
  TriangleAlert,
  Wifi,
  WifiOff,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { AgentSidebarContext } from "../../hooks/useAgentSidebar";
import { machineRequest } from "./agentContext";
import { SidebarVisibilityContext } from "../../hooks/sidebarVisibility";
import type { FleetMachine } from "./api";
import { MachineActions, type ProcessAction } from "./MachineActions";
import { FleetProcessPanel } from "./FleetProcessPanel";
import { useProcessPanel } from "./useProcessPanel";
import {
  formatPercent,
  machineName,
  machineHostname,
  machineIps,
} from "./format";
import { useFleetTerminal } from "./useFleetTerminal";
import {
  FleetMachineFilters,
  type MachineFilters,
} from "./FleetMachineFilters";
import { statuses } from "./filters";
import { FleetResourceMeters } from "./FleetResourceMeters";

const icons = {
  all: Layers,
  online: Wifi,
  attention: TriangleAlert,
  offline: WifiOff,
};
type Status = (typeof statuses)[number];
interface OverviewProps extends MachineFilters {
  machines: FleetMachine[];
  source: string;
  counts: Record<Status, number>;
  labels: Record<Status | "unknown", string>;
  samplingLabels: Record<FleetMachine["sampling"], string>;
  alarms: ReadonlyMap<string, string[]>;
  selectedId: string | null;
  view: Status;
  showEmpty: boolean;
}

export function FleetOverview(props: OverviewProps) {
  const { t, i18n } = useTranslation();
  const { machines, labels, metrics, view, query, updateRoute } = props;
  const percent = formatPercent(i18n.language);
  const terminal = useFleetTerminal(props.source);
  const sidebar = useContext(AgentSidebarContext);
  const board = useRef<HTMLDivElement>(null);
  const panel = useProcessPanel(props.source, machines, board);
  const target = (machine: FleetMachine) => ({
    machine,
    source: props.source,
    connection: labels[machine.connection],
    sampling: props.samplingLabels[machine.sampling],
    reasons: props.alarms.get(machine.id),
  });
  function ask(machine: FleetMachine, trigger: HTMLButtonElement) {
    if (!sidebar || sidebar.busy) return;
    const info =
      panel.machine?.id === machine.id && panel.kind === "processes"
        ? sidebar.readContext(sidebar.route)
        : null;
    if (panel.machine) panel.close();
    updateRoute({ machine: machine.id });
    sidebar.openContext(
      info ?? machineRequest(t, i18n.language, target(machine)),
      trigger,
    );
  }
  const time = new Intl.DateTimeFormat(i18n.language, { timeStyle: "medium" });
  return (
    <section className="min-w-0" aria-label={t("fleetMonitor.overview")}>
      <OverviewFilters {...props} />
      <div
        ref={board}
        className="fleet-board"
        data-docked={!!panel.machine && panel.docked}
      >
        {machines.length ? (
          <ul className="fleet-machines">
            {machines.map((machine) => (
              <MachineCard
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
                inspecting={
                  panel.machine?.id === machine.id ? panel.kind : undefined
                }
                docked={panel.docked}
                ask={sidebar ? (trigger) => ask(machine, trigger) : undefined}
                inspect={(trigger, kind) =>
                  panel.inspect(machine.id, trigger, kind)
                }
              />
            ))}
          </ul>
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
        {panel.machine && panel.kind && (
          <FleetProcessPanel
            kind={panel.kind}
            key={JSON.stringify([
              props.source,
              panel.machine.id,
              panel.machine.connection,
              panel.kind,
            ])}
            {...target(panel.machine)}
            ask={
              sidebar ? (trigger) => ask(panel.machine!, trigger) : undefined
            }
            docked={panel.docked}
            close={panel.close}
          />
        )}
      </div>
    </section>
  );
}

function OverviewFilters({
  counts,
  labels,
  view,
  query,
  sort,
  metrics,
  updateRoute,
}: OverviewProps) {
  const { t } = useTranslation();
  const sidebar = useContext(SidebarVisibilityContext);
  const sidebarVisible =
    sidebar?.routeSidebarContainer && sidebar.resourcePanelVisible;
  return (
    <div className="fleet-filters">
      <div
        className="fleet-filter-counts"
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
      {!sidebarVisible && (
        <FleetMachineFilters
          query={query}
          sort={sort}
          metrics={metrics}
          updateRoute={updateRoute}
        />
      )}
    </div>
  );
}

type CardProps = Pick<OverviewProps, "source" | "metrics"> &
  ProcessAction & {
    machine: FleetMachine;
    terminal: ReturnType<typeof useFleetTerminal>;
    percent: ReturnType<typeof formatPercent>;
    time: Intl.DateTimeFormat;
    connection: string;
    sampling: string;
    reasons?: string[];
    selected: boolean;
  };

function MachineCard({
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
  inspecting,
  ask,
  docked,
  inspect,
}: CardProps) {
  const { t } = useTranslation();
  const card = useRef<HTMLLIElement>(null);
  const name = machineName(machine, t("fleetMonitor.local"));
  useEffect(() => {
    if (selected) card.current?.scrollIntoView?.({ block: "nearest" });
  }, [selected]);
  return (
    <li
      ref={card}
      aria-label={name}
      className="fleet-machine app-panel min-w-0"
      data-selected={selected}
      data-inspecting={!!inspecting}
      data-attention={!!reasons}
    >
      <div className="fleet-machine-header">
        <MachineIdentity machine={machine} name={name} terminal={terminal} />
        <MachineStatus
          machine={machine}
          connection={connection}
          sampling={sampling}
          time={time}
        />
        <MachineActions
          machine={machine}
          source={source}
          ask={ask}
          inspecting={inspecting}
          docked={docked}
          inspect={inspect}
        />
      </div>
      <FleetResourceMeters
        machine={machine}
        metrics={metrics}
        percent={percent}
      />
      {terminal.failed === machine.id && (
        <span className="fleet-notice text-xs text-warning" role="alert">
          {t(
            machine.local
              ? "terminal.chooseProject"
              : "fleetMonitor.terminalError",
          )}
        </span>
      )}
      {reasons && (
        <span className="fleet-notice flex items-center gap-1.5 text-xs text-warning">
          <TriangleAlert size={13} aria-hidden="true" />
          {reasons.join(" / ")}
        </span>
      )}
    </li>
  );
}

function MachineIdentity({
  machine,
  name,
  terminal,
}: Pick<CardProps, "machine" | "terminal"> & { name: string }) {
  const { t } = useTranslation();
  const online = machine.connection === "online";
  const opening = terminal.opening === machine.id;
  const openLabel = t("fleetMonitor.openTerminal", { machine: name });
  const platform = [machine.os, machine.arch, machineHostname(machine, name)]
    .filter(Boolean)
    .join(" · ");
  const ips = machineIps(machine);
  return (
    <div className="fleet-identity relative flex min-w-0 flex-wrap items-baseline gap-x-2">
      <button
        type="button"
        className="fleet-terminal min-w-0 rounded text-left disabled:cursor-not-allowed"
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
        <span className="fleet-name flex items-center gap-1 font-semibold">
          <span className="min-w-0 break-words">{name}</span>
          {online && (
            <ArrowUpRight
              size={13}
              className="shrink-0 text-accent"
              aria-hidden="true"
            />
          )}
        </span>
      </button>
      {ips && (
        <span className="min-w-0 break-words text-xs tabular-nums text-secondary">
          <span className={ips.current ? "text-muted" : "text-warning"}>
            {t(ips.label)}
          </span>{" "}
          {ips.addresses.map((ip, i) => (
            <span key={ip}>
              {i > 0 && " / "}
              <bdi dir="ltr" className="select-all cursor-text">
                {ip}
              </bdi>
            </span>
          ))}
        </span>
      )}
      <span
        className="min-w-0 basis-full break-words text-xs text-muted"
        title={platform}
      >
        {platform}
      </span>
    </div>
  );
}

function MachineStatus({
  machine,
  connection,
  sampling,
  time,
}: Pick<CardProps, "machine" | "connection" | "sampling" | "time">) {
  const { t, i18n } = useTranslation();
  const online = machine.connection === "online";
  const fresh = online && machine.sampling === "fresh";
  const sample = machine.sample;
  return (
    <div className="fleet-status min-w-0 text-xs text-right">
      <span className={online ? "text-success" : "text-muted"}>
        <span
          className="mr-1.5 inline-block size-1.5 rounded-full bg-current align-middle"
          aria-hidden="true"
        />
        {connection}
      </span>
      {!fresh && (online || sample) && (
        <span className="ml-1 text-warning">{sampling}</span>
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
          {new Date(sample.at).toDateString() === new Date().toDateString()
            ? time.format(sample.at)
            : new Date(sample.at).toLocaleString(i18n.language, {
                dateStyle: "short",
                timeStyle: "medium",
              })}
        </time>
      )}
    </div>
  );
}
