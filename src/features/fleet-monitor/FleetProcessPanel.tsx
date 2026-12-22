import { useEffect, useRef } from "react";
import { X, MessageSquarePlus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAgentContextSource } from "../../hooks/useAgentSidebar";
import { machineRequest } from "./agentContext";
import { AppDialog } from "../../components/AppDialog";
import { machineName } from "./format";
import type { FleetMachine } from "./api";
import { FleetProcesses } from "./FleetProcesses";
import { useProcessSample } from "./useProcessSample";
import { useProcessRows } from "./useProcessRows";
import "./fleet-processes.css";

export function FleetProcessPanel({
  machine,
  source,
  connection,
  sampling,
  reasons,
  ask,
  docked,
  close,
}: {
  machine: FleetMachine;
  connection: string;
  sampling: string;
  reasons?: string[];
  ask?: (trigger: HTMLButtonElement) => void;
  source: string;
  docked: boolean;
  close: () => void;
}) {
  const { t, i18n } = useTranslation();
  const title =
    machineName(machine, t("fleetMonitor.local")) +
    " · " +
    t("fleetMonitor.processes");
  const dismiss = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (docked) dismiss.current?.focus({ preventScroll: true });
  }, [docked, machine.id]);
  // The data and interaction state survive a switch between drawer and dock.
  const readings = useProcessSample(machine, source);
  const table = useProcessRows(readings.sample?.rows ?? []);
  useAgentContextSource(
    () =>
      machineRequest(
        t,
        i18n.language,
        { machine, source, connection, sampling, reasons },
        {
          rows: table.rows,
          at: readings.sample?.at,
          error: readings.error,
        },
      ),
    { priority: 10 },
  );
  const content = (
    <div className="fleet-process-body">
      <FleetProcesses readings={readings} table={table} />
      {ask && (
        <button
          type="button"
          className="app-button-secondary shrink-0"
          onClick={(event) => ask(event.currentTarget)}
        >
          <MessageSquarePlus size={15} aria-hidden="true" />
          {t("fleetMonitor.askAgent")}
        </button>
      )}
    </div>
  );
  if (!docked)
    return (
      <AppDialog className="fleet-process-dialog" title={title} onClose={close}>
        {content}
      </AppDialog>
    );
  return (
    <aside
      className="app-panel fleet-process-dock"
      aria-label={title}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.stopPropagation();
          close();
        }
      }}
    >
      <header className="flex items-center justify-between gap-2">
        <h2 className="min-w-0 break-all text-lg font-semibold">{title}</h2>
        <button
          ref={dismiss}
          type="button"
          className="app-button-ghost"
          aria-label={t("common.close")}
          onClick={close}
        >
          <X size={17} aria-hidden="true" />
        </button>
      </header>
      {content}
    </aside>
  );
}
