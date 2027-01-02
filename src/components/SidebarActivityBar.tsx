import { useId } from "react";
import {
  useFleetMonitorActivityUrl,
  useFleetMonitorActiveCount,
} from "@app/fleet-monitor";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { cn } from "../utils";
import { workbenchModules } from "../app/product/workbench";
import { useBotEntryPath } from "../hooks/useBotEntryPath";
import { activityEntry } from "../app/product/activityEntries";
import { useSidebarPreferences } from "../app/product/sidebarPreferences";
import { activeSidebarPanel, type SidebarPanel } from "../lib/sidebarSections";
import { ActivityBarIcon, type ActivityIcon } from "./ActivityBarIcon";
import { ActivityOverflow } from "./ActivityOverflow";
import { AutomationActivityBadge } from "./AutomationActivityBadge";

export function SidebarActivityBar({
  panelOpen,
  panelId,
  selectedPanel,
  manualSelection,
  onSelectPanel,
  updateVersion,
  gitChanges,
  gitSidebarOpen,
  onSelectGit,
}: {
  panelOpen: boolean;
  panelId: string;
  selectedPanel: SidebarPanel;
  manualSelection: boolean;
  onSelectPanel: (panel: SidebarPanel, mode?: "toggle" | "open") => void;
  updateVersion?: string;
  gitChanges?: { count: number; truncated: boolean };
  gitSidebarOpen: boolean;
  onSelectGit: () => void;
}) {
  const { t } = useTranslation();
  const { visiblePrimary, visibleBottom } = useSidebarPreferences();
  const { pathname } = useLocation();
  const routePanel = activeSidebarPanel(pathname);
  const botPath = useBotEntryPath(pathname);
  const fleetActiveCount = useFleetMonitorActiveCount();
  const fleetActivityUrl = useFleetMonitorActivityUrl();
  const automationStatusId = useId();
  const panelActive = routePanel !== null || (panelOpen && manualSelection);
  const itemClass =
    "activity-bar-item relative isolate flex w-full shrink-0 items-center justify-center outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent";
  const activeClass = "activity-bar-item-active text-primary";
  const idleClass = "text-muted hover:text-primary";
  const renderLink = (item: {
    name: string;
    path: string;
    icon: ActivityIcon;
    update?: boolean;
  }) => {
    const isAutomation = item.path === workbenchModules.automation.path;
    const ownedPanel =
      item.path === workbenchModules.messages.path ||
      item.path === workbenchModules["agent-team"].path
        ? "agent-team"
        : item.path === workbenchModules.toolbox.path
          ? "toolbox"
          : isAutomation
            ? "automation"
            : item.path === workbenchModules["fleet-monitor"].path
              ? "fleet-monitor"
              : item.path === workbenchModules.workflows.path
                ? "workflows"
                : item.path === workbenchModules.contributions.path
                  ? "contributions"
                  : undefined;
    const active = ownedPanel
      ? routePanel === ownedPanel && selectedPanel === ownedPanel
      : !panelActive &&
        (pathname === item.path ||
          (item.path === "/discover" && pathname === "/install"));
    const link = (
      <Link
        to={
          ownedPanel === "fleet-monitor"
            ? (fleetActivityUrl ?? item.path)
            : item.path
        }
        data-sidebar-panel={ownedPanel}
        aria-expanded={
          item.path === "/git"
            ? pathname === "/git" && gitSidebarOpen
            : ownedPanel
              ? active && panelOpen
              : undefined
        }
        aria-controls={ownedPanel && active ? panelId : undefined}
        onClick={
          ownedPanel
            ? (event) => {
                if (
                  event.button !== 0 ||
                  event.metaKey ||
                  event.ctrlKey ||
                  event.altKey ||
                  event.shiftKey
                )
                  return;
                if (
                  (ownedPanel === "toolbox" ||
                    ownedPanel === "agent-team" ||
                    ownedPanel === "workflows") &&
                  routePanel !== ownedPanel
                ) {
                  onSelectPanel(ownedPanel, "open");
                  return;
                }
                if (ownedPanel !== "toolbox" && pathname !== item.path) return;
                event.preventDefault();
                onSelectPanel(ownedPanel);
              }
            : item.path === "/git"
              ? (event) => {
                  if (pathname !== item.path) return;
                  event.preventDefault();
                  onSelectGit();
                }
              : undefined
        }
        title={item.name}
        aria-label={item.name}
        aria-describedby={isAutomation ? automationStatusId : undefined}
        aria-current={active ? "page" : undefined}
        className={cn(itemClass, active ? activeClass : idleClass)}
      >
        <ActivityBarIcon name={item.icon} />
        <span className="activity-label">{item.name}</span>
        {isAutomation && <AutomationActivityBadge id={automationStatusId} />}
        {item.path === "/git" && gitChanges && gitChanges.count > 0 && (
          <span
            role="status"
            aria-label={t(
              gitChanges.truncated
                ? "git.changedFilesTruncated"
                : "git.changedFiles",
              { count: gitChanges.count },
            )}
            title={t(
              gitChanges.truncated
                ? "git.changedFilesTruncated"
                : "git.changedFiles",
              { count: gitChanges.count },
            )}
            className="activity-bar-count absolute flex items-center justify-center rounded-full bg-accent text-white tabular-nums"
          >
            {gitChanges.count > 999
              ? "999+"
              : `${gitChanges.count}${gitChanges.truncated ? "+" : ""}`}
          </span>
        )}
        {item.update && updateVersion && (
          <span
            className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-amber-400"
            role="status"
            aria-label={t("settings.updateAvailable", {
              version: updateVersion,
            })}
          />
        )}
      </Link>
    );
    if (ownedPanel !== "fleet-monitor" || fleetActiveCount === 0)
      return { active, node: link };
    const openAlerts = t("fleetMonitor.openAlerts", {
      count: fleetActiveCount,
    });
    return {
      active,
      node: (
        <div className="relative">
          {link}
          <Link
            to={`${item.path}/alerts`}
            aria-label={openAlerts}
            title={openAlerts}
            className="activity-bar-count absolute z-10 flex items-center justify-center rounded-full bg-warning text-background font-semibold tabular-nums focus-visible:ring-2 focus-visible:ring-accent"
          >
            {fleetActiveCount > 99 ? "99+" : fleetActiveCount}
          </Link>
        </div>
      ),
    };
  };

  const renderPanel = (
    panel: SidebarPanel,
    label: string,
    icon: ActivityIcon,
  ) => {
    const active = panelActive && selectedPanel === panel;
    return {
      active,
      node: (
        <button
          type="button"
          data-sidebar-panel={panel}
          title={label}
          aria-label={label}
          aria-current={active ? "page" : undefined}
          aria-expanded={panelOpen && selectedPanel === panel}
          aria-controls={panelId}
          onClick={() => onSelectPanel(panel)}
          className={cn(itemClass, active ? activeClass : idleClass)}
        >
          <ActivityBarIcon name={icon} />
          <span className="activity-label">{label}</span>
        </button>
      ),
    };
  };

  const renderItem = (id: string) => {
    const entry = activityEntry(id);
    if (!entry) return [];
    const name = t(entry.label);
    const item = entry.path
      ? renderLink({
          name,
          path: id === "agent-team" ? botPath : entry.path,
          icon: entry.icon,
          update: id === "settings",
        })
      : renderPanel(entry.panel, name, entry.icon);
    return [{ id, ...item }];
  };
  return (
    <nav
      aria-label={t("sidebar.navigation")}
      className="workbench-activity-bar flex shrink-0 flex-col bg-bg-secondary"
    >
      <ActivityOverflow
        label={t("sidebar.moreViews")}
        items={visiblePrimary.flatMap(renderItem)}
        triggerClass={cn(itemClass, idleClass)}
      />
      <div className="shrink-0">
        {visibleBottom.flatMap(renderItem).map(({ id, node }) => (
          <div key={id}>{node}</div>
        ))}
      </div>
    </nav>
  );
}
