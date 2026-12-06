import { ChartColumn } from "lucide-react";
import { Fragment, type ComponentType, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import "@vscode/codicons/dist/codicon.css";
import { useTranslation } from "react-i18next";
import { cn } from "../utils";
import { featureModules } from "@app/features";
import { useWorkbench, workbenchModules } from "../app/product/workbench";
import { activeSidebarPanel, type SidebarPanel } from "../lib/sidebarSections";
import { ApplicationManagementIcon } from "./ApplicationManagementIcon";
import { SkillIcon } from "./SkillIcon";

type ActivityIcon =
  | "files"
  | "search"
  | "layout"
  | "checklist"
  | "clock"
  | "chart-column"
  | "source-control"
  | "extensions"
  | "applications"
  | "skill"
  | "cloud"
  | "globe"
  | "plug"
  | "settings-gear";

function ActivityBarIcon({ name }: { name: ActivityIcon }) {
  if (name === "applications") {
    return <ApplicationManagementIcon className="activity-bar-icon" />;
  }
  if (name === "chart-column") {
    return <ChartColumn className="activity-bar-icon" aria-hidden="true" />;
  }
  if (name === "skill") return <SkillIcon className="activity-bar-icon" />;
  return (
    <span
      className={`codicon codicon-${name} activity-bar-icon`}
      aria-hidden="true"
    />
  );
}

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
  onSelectPanel: (panel: SidebarPanel) => void;
  updateVersion?: string;
  gitChanges?: { count: number; truncated: boolean };
  gitSidebarOpen: boolean;
  onSelectGit: () => void;
}) {
  const { t } = useTranslation();
  const { sidebar } = useWorkbench();
  const { pathname } = useLocation();
  const routePanel = activeSidebarPanel(pathname);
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
    const ownsPanel = item.path === workbenchModules.applications.path;
    const active = ownsPanel
      ? pathname === item.path && selectedPanel === "applications"
      : !panelActive &&
        (pathname === item.path ||
          (item.path === "/discover" && pathname === "/install"));
    return (
      <Link
        key={item.path}
        to={item.path}
        aria-expanded={
          item.path === "/git"
            ? pathname === "/git" && gitSidebarOpen
            : ownsPanel
              ? active && panelOpen
              : undefined
        }
        aria-controls={ownsPanel && active ? panelId : undefined}
        onClick={
          ownsPanel
            ? (event) => {
                if (
                  pathname !== item.path ||
                  event.button !== 0 ||
                  event.metaKey ||
                  event.ctrlKey ||
                  event.altKey ||
                  event.shiftKey
                )
                  return;
                event.preventDefault();
                onSelectPanel("applications");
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
        aria-current={active ? "page" : undefined}
        className={cn(itemClass, active ? activeClass : idleClass)}
      >
        <ActivityBarIcon name={item.icon} />
        <span className="sr-only">{item.name}</span>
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
  };

  const renderPanel = (
    panel: SidebarPanel,
    label: string,
    icon: ActivityIcon | ComponentType<{ className?: string }>,
  ) => {
    const Icon = typeof icon === "string" ? null : icon;
    const active = panelActive && selectedPanel === panel;
    return (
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
        {typeof icon === "string" ? (
          <ActivityBarIcon name={icon} />
        ) : (
          Icon && <Icon className="activity-bar-icon" />
        )}
      </button>
    );
  };

  const items: Record<string, () => ReactNode> = Object.create(null);
  for (const [id, module] of Object.entries(workbenchModules)) {
    if (!("label" in module)) continue;
    const name = t(module.label);
    const icon = module.icon as ActivityIcon;
    items[id] =
      "path" in module
        ? () =>
            renderLink({
              name,
              path: module.path,
              icon,
              update: id === "settings",
            })
        : () => renderPanel(id, name, icon);
  }
  for (const feature of featureModules) {
    items[feature.id] = () =>
      renderPanel(
        feature.sidebar.id,
        t(feature.sidebar.labelKey),
        feature.sidebar.icon,
      );
  }
  const renderItem = (id: string) => {
    const render = items[id];
    return render ? <Fragment key={id}>{render()}</Fragment> : null;
  };
  return (
    <nav
      aria-label={t("sidebar.navigation")}
      className="workbench-activity-bar flex shrink-0 flex-col bg-bg-secondary"
    >
      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-hide">
        {sidebar.primary.map(renderItem)}
      </div>
      <div className="shrink-0">{sidebar.bottom.map(renderItem)}</div>
    </nav>
  );
}
