import { AppWindow, ListTree } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import type { FleetMachine } from "./api";

export interface ProcessAction {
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
