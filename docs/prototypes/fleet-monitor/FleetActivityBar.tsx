import type { Ref } from "react";
import { Activity, TerminalSquare } from "lucide-react";
import standard from "../../../products/standard.json";
import { modules } from "../../../products/workbench.json";
import { ActivityBarIcon } from "../../../src/components/ActivityBarIcon";
import zh from "../../../src/i18n/zh.json";

function moduleItem(id: string) {
  const module = modules[id as keyof typeof modules];
  if (!module) return null;
  const icon = "icon" in module ? module.icon : TerminalSquare;
  const key = "label" in module ? module.label : "herdr.title";
  const [section, item] = key.split(".");
  const labels = zh[section as keyof typeof zh] as
    Record<string, string> | undefined;
  const title = labels?.[item] ?? key;
  return (
    <span
      key={id}
      className="activity-bar-item fleet-nav-item fleet-nav-placeholder"
      title={title}
      aria-hidden="true"
    >
      <ActivityBarIcon name={icon} />
    </span>
  );
}

export function FleetActivityBar({
  button,
  unread,
  panelOpen,
  managing,
  mode,
  showApplications,
  openManagement,
  togglePanel,
  openAlerts,
}: {
  button: Ref<HTMLButtonElement>;
  unread: number;
  panelOpen: boolean;
  managing: boolean;
  mode: "monitor" | "applications";
  showApplications: () => void;
  openManagement?: () => void;
  togglePanel: () => void;
  openAlerts: () => void;
}) {
  return (
    <nav
      className="workbench-activity-bar fleet-activity-bar"
      aria-label="工作台侧栏"
    >
      <div className="fleet-nav-primary">
        {standard.sidebar.primary.map((id) => (
          <div key={id}>
            {id === "herdr" && openManagement ? (
              <button
                type="button"
                className={`activity-bar-item fleet-nav-item ${managing ? "activity-bar-item-active" : ""}`}
                title="Herdr · 管理机器"
                aria-label="Herdr 机器管理"
                aria-current={managing ? "page" : undefined}
                aria-controls="herdr-machine-management"
                onClick={openManagement}
              >
                <ActivityBarIcon name={TerminalSquare} />
              </button>
            ) : id === "toolbox" ? (
              <button
                type="button"
                className={`activity-bar-item fleet-nav-item ${mode === "applications" && !managing ? "activity-bar-item-active" : ""}`}
                title="工具箱"
                aria-label="工具箱"
                aria-current={
                  mode === "applications" && !managing ? "page" : undefined
                }
                aria-expanded={
                  mode === "applications" && !managing && panelOpen
                }
                aria-controls="fleet-machine-sidebar"
                onClick={showApplications}
              >
                <ActivityBarIcon name={modules.toolbox.icon} />
              </button>
            ) : (
              id !== "fleet-monitor" && moduleItem(id)
            )}
            {id === "fleet-monitor" && (
              <div className="fleet-monitor-entry">
                <button
                  ref={button}
                  type="button"
                  className={`activity-bar-item fleet-nav-item ${!managing && mode === "monitor" ? "activity-bar-item-active" : ""}`}
                  title="多机器监控"
                  aria-label="多机器监控"
                  aria-current={
                    !managing && mode === "monitor" ? "page" : undefined
                  }
                  aria-expanded={panelOpen && !managing && mode === "monitor"}
                  aria-controls="fleet-machine-sidebar"
                  onClick={togglePanel}
                >
                  <ActivityBarIcon name={Activity} />
                </button>
                {unread > 0 && (
                  <button
                    type="button"
                    className="activity-bar-count"
                    aria-label={`查看 ${unread} 条未读监控提醒`}
                    aria-controls="fleet-machines"
                    onClick={openAlerts}
                  >
                    {unread > 99 ? "99+" : unread}
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="fleet-nav-bottom">
        {standard.sidebar.bottom.map(moduleItem)}
      </div>
    </nav>
  );
}
