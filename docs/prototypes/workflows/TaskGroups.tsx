import { useState, useEffect, useSyncExternalStore } from "react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { Workflow } from "lucide-react";
import { AppProvider } from "../../../src/context/AppContext";
import { Automation } from "../../../src/views/Automation";
import { SidebarVisibilityContext } from "../../../src/hooks/sidebarVisibility";
import type { Flow } from "./model";
import {
  flowIds,
  translations,
  setPreviewFlows,
  subscribe,
  getVersion,
} from "./automationPreview";
import "./task-groups.css";

type Props = { flows: Flow[]; open: (index: number) => void };
function Workspace({ flows, open }: Props) {
  const [sidebar, setSidebar] = useState<HTMLDivElement | null>(null);
  const [visible, toggle] = useState(true);
  const version = useSyncExternalStore(subscribe, getVersion);
  useEffect(() => setPreviewFlows(flows), [flows, version]);
  return (
    <SidebarVisibilityContext.Provider
      value={{
        routeSidebarContainer: sidebar,
        resourcePanelVisible: visible,
        setResourcePanelVisible: toggle,
      }}
    >
      <div className="automation-workspace">
        <div className="preview-groups" hidden={!visible} ref={setSidebar} />
        <div className="automation-body production-page">
          <Automation
            taskLink={(id, compact) => {
              const index = flowIds.get(id);
              if (index === undefined) return null;
              return (
                <button
                  className={
                    compact ? "app-button-ghost" : "app-button-secondary"
                  }
                  aria-label={
                    compact ? "查看流程 " + flows[index]?.name : "查看流程"
                  }
                  title="查看流程"
                  onClick={() => open(index)}
                >
                  <Workflow size={15} />
                  {!compact && "查看流程"}
                </button>
              );
            }}
          />
        </div>
      </div>
    </SidebarVisibilityContext.Provider>
  );
}
export function TaskGroups(props: Props) {
  return (
    <I18nextProvider i18n={translations}>
      <MemoryRouter initialEntries={["/automation"]}>
        <AppProvider>
          <Workspace {...props} />
        </AppProvider>
      </MemoryRouter>
    </I18nextProvider>
  );
}
