import { useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { SidebarVisibilityContext } from "../../hooks/sidebarVisibility";
import { AutomationFleet } from "../../hooks/automationFleet";
import { FleetPins } from "./useFleetPins";
import { FleetSidebar } from "./FleetSidebar";
import { useFleetDirectory } from "./useFleetDirectory";
import { RemoteAutomationSidebar } from "../../components/RemoteAutomationSidebar";
import { RemoteAutomations } from "../../components/RemoteAutomations";

export function AutomationMachines({
  children,
  remoteSidebar,
  onPick,
}: {
  children: ReactNode;
  onPick?: () => void;
  remoteSidebar?: HTMLDivElement | null;
}) {
  const { t } = useTranslation();
  const sidebar = useContext(SidebarVisibilityContext)?.routeSidebarContainer;
  const [params, setParams] = useSearchParams();
  const selected = params.get("machine") || "local";
  function updateRoute(values: Record<string, string | null>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if (values.source || "machine" in values) next.delete("task");
    setParams(next, { replace: true });
  }
  const {
    source,
    pins,
    query,
    sort,
    metrics,
    sourceSelect,
    machines,
    sidebarMachines,
    machinesById,
    refresh,
    error,
    snapshot,
    showEmpty,
  } = useFleetDirectory(params, updateRoute);
  const machine = machinesById.get(selected);
  const failure = error || snapshot?.error || pins.error;
  const unavailable = t(
    snapshot?.loaded || failure ? "automation.remoteOffline" : "common.loading",
  );
  return (
    <>
      {sidebar &&
        createPortal(
          <FleetPins.Provider value={pins}>
            <FleetSidebar
              source={source}
              sourceSelect={sourceSelect}
              machines={sidebarMachines}
              machineId={selected}
              selectMachine={(id) => {
                updateRoute({ machine: id, q: null });
                // A changed route closes the directory when the new machine renders.
                if ((id ?? "local") === selected) onPick?.();
              }}
              loaded={showEmpty}
              query={query}
              sort={sort}
              metrics={metrics}
              updateRoute={updateRoute}
              refresh={refresh}
            />
          </FleetPins.Provider>,
          sidebar,
        )}
      {failure && (
        <p role="alert" className="text-xs text-danger">
          {failure}
        </p>
      )}
      {selected === "local" ? (
        <AutomationFleet.Provider value={machines}>
          {children}
        </AutomationFleet.Provider>
      ) : (
        <>
          <div className="app-toolbar mb-3">
            <button
              type="button"
              className="app-button-secondary"
              onClick={() => updateRoute({ machine: null, q: null })}
            >
              {t("automation.backToLocal")}
            </button>
            <span className="text-xs text-muted">
              {source} / {machine?.name ?? selected}
            </span>
          </div>
          {machine &&
          !machine.local &&
          machine.connection === "online" &&
          !error &&
          !snapshot?.error ? (
            <RemoteAutomations
              key={JSON.stringify([source, selected])}
              source={source}
              target={selected}
              name={machine.name}
              sidebar={remoteSidebar}
            />
          ) : (
            <div className="flex items-center gap-2 text-sm text-muted">
              <RemoteAutomationSidebar
                container={remoteSidebar}
                name={machine?.name ?? selected}
                refresh={refresh}
                message={unavailable}
              />
              {unavailable}
              <button className="app-button-secondary" onClick={refresh}>
                {t("automation.refresh")}
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}
