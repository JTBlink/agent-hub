import { AppWindow, ListTree, MessageSquarePlus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import type { FleetMachine } from "./api";
import { CopyMachine } from "./CopyMachine";

export interface ProcessAction {
  ask?: (trigger: HTMLButtonElement) => void;
  docked: boolean;
  inspecting: boolean;
  inspect: (trigger: HTMLButtonElement) => void;
}

export function MachineActions({
  machine,
  source,
  docked,
  inspecting,
  inspect,
  ask,
}: ProcessAction & {
  machine: FleetMachine;
  source: string;
}) {
  const { t } = useTranslation();
  const label = t("fleetMonitor.processes");
  const apps = t("fleetMonitor.viewApplications");
  const online = machine.connection === "online";
  const applicationUrl = new URLSearchParams({ machine: machine.id, source });
  return (
    <div className="fleet-machine-actions flex items-center gap-1">
      <button
        type="button"
        className="app-button-secondary"
        aria-haspopup={docked ? undefined : "dialog"}
        aria-expanded={docked ? inspecting : undefined}
        disabled={!online && !inspecting}
        title={online ? label : t("fleetMonitor.processOffline")}
        onClick={(event) => inspect(event.currentTarget)}
      >
        <ListTree size={15} aria-hidden="true" />
        <span>{label}</span>
      </button>
      <CopyMachine machine={machine} source={source} />
      {ask && (
        <button
          type="button"
          className="app-button-ghost"
          aria-label={t("fleetMonitor.askAgent")}
          title={t("fleetMonitor.askAgent")}
          onClick={(e) => ask(e.currentTarget)}
        >
          <MessageSquarePlus size={16} aria-hidden="true" />
        </button>
      )}
      <Link
        to={`/applications?${applicationUrl}`}
        aria-label={apps}
        title={apps}
        className="app-button-ghost"
      >
        <AppWindow size={16} aria-hidden="true" />
      </Link>
    </div>
  );
}
