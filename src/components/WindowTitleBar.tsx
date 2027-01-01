import { useRecentRemoteProjects } from "../lib/recentRemoteProjects";
import { showProjectPathMenu } from "../lib/projectPathMenu";
import { featureSettingsPath } from "../lib/featureSettingsNavigation";
import {
  applicationExecutionsPath,
  volumePath,
} from "../features/toolbox/routes";
import { ApplicationManagementIcon } from "./ApplicationManagementIcon";
import { OpenProjectInVscode } from "./OpenProjectInVscode";
import { Link, useLocation, useMatch, useNavigate } from "react-router-dom";
import {
  ChartColumn,
  Folder,
  Monitor,
  CircleHelp,
  PanelRight,
  RefreshCw,
  Search,
  Settings,
  Trash2,
} from "lucide-react";
import { useState, Fragment, useContext } from "react";
import { useTranslation } from "react-i18next";
import { useApp } from "../context/AppContext";
import { ThemedSelect } from "./ThemedSelect";
import { useWorkspaceSelection } from "../hooks/useWorkspaceSelection";
import { recentProjects } from "../lib/recentProjects";
import { compactHomePath } from "../utils";
import type { Project } from "../lib/tauri";
import { RemoveProjectDialog } from "./worktree/RemoveProjectDialog";
import { WorktreeCheckoutSwitcher } from "./worktree/WorktreeCheckoutSwitcher";

import {
  useWorkbench,
  workbenchShortcutLabel,
  workbenchModules,
  type BuiltinModule,
} from "../app/product/workbench";
import { featureModules } from "@app/features";
import { useHerdrProjectSessions } from "@app/herdr";
import { SidebarVisibilityContext } from "../hooks/sidebarVisibility";
import {
  AgentSidebarContext,
  useAgentContextSource,
} from "../hooks/useAgentSidebar";
import { workbenchAgentRequest } from "../lib/agentSidebarContext";
import "@vscode/codicons/dist/codicon.css";

export function WindowTitleBar({
  onOpenCommands,
  onRefresh,
}: {
  onOpenCommands: () => void;
  onRefresh?: () => void;
}) {
  const { t } = useTranslation();
  const remoteProjects = useRecentRemoteProjects();
  const { layout, shortcuts } = useWorkbench();
  const sidebarVisibility = useContext(SidebarVisibilityContext);
  const agentSidebar = useContext(AgentSidebarContext);
  const { pathname, search, key } = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(search);
  params.delete("tab");
  params.delete("pane");
  const activeRemote = remoteProjects.find(
    (item) => item.url === pathname + "?" + params.toString(),
  );
  const remotePage = pathname.startsWith("/herdr/remote/");
  const projectRoute = useMatch("/project/:id/*");
  const { projects } = useApp();
  const [removeTarget, setRemoveTarget] = useState<Project | null>(null);
  const { sessions: herdrSessions, refresh: refreshHerdrSessions } =
    useHerdrProjectSessions(projects.map((item) => item.path));
  const selection = useWorkspaceSelection(projects);
  const project = projects.find((item) => item.id === projectRoute?.params.id);
  const selectedProject = remotePage ? undefined : selection.project;
  const vscodePath = selection.path;
  // Projects outside the side panel's HC session stay hidden; the current one stays selectable.
  const recent = recentProjects(projects, selectedProject?.id).filter(
    (item) =>
      item.id === selectedProject?.id ||
      herdrSessions?.inCurrent(item.path) !== false,
  );
  const choices = [
    ...remoteProjects.map((item) => ({
      ...item,
      value: item.url,
      remote: true,
    })),
    ...recent.map((item) => ({ ...item, value: item.id, remote: false })),
  ];
  const byValue = new Map(choices.map((item) => [item.value, item]));
  const counts = new Map<string, number>();
  for (const { name } of choices) {
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const pageTitles: Record<string, string> = {
    "/": t("sidebar.dashboard"),
    "/tasks": t("tasks.title"),
    [workbenchModules.contributions.path]: t("contributions.title"),
    [workbenchModules.messages.path]: t("agentTeam.title"),
    [workbenchModules["agent-team"].path]: t("agentTeam.title"),
    [workbenchModules.workflows.path]: t("workflows.title"),
    "/automation": t("automation.title"),
    [workbenchModules["fleet-monitor"].path]: t("fleetMonitor.title"),
    [workbenchModules.traces.path]: t("traces.title"),
    [workbenchModules.applications.path]: t("applications.title"),
    [applicationExecutionsPath]: t("applications.history"),
    "/git": "Git",
    [workbenchModules.toolbox.path]: t("toolbox.volumes"),
    [volumePath]: t("toolbox.volumes"),
    "/ports": t("ports.title"),
    "/preview": t("preview.title"),
    "/my-skills": t("sidebar.mySkills"),
    "/discover": t("discovery.title"),
    "/install": t("discovery.title"),
    "/backup": t("sidebar.backup"),
    "/settings": t("sidebar.settings"),
    [featureSettingsPath]: t("featureSettings.title"),
    "/terminal": t("terminal.title"),
    "/help": t("help.pageTitle"),
    "/global-workspace": t("sidebar.globalWorkspace"),
    "/lobster-workspace": t("sidebar.globalWorkspace"),
  };
  const pageTitle =
    activeRemote?.name ??
    project?.name ??
    pageTitles[pathname] ??
    pageTitles[`/${pathname.split("/")[1]}`];
  const title = pageTitle ?? t("app.name");
  const readPageContext = () =>
    workbenchAgentRequest(selectedProject, vscodePath, t, pathname, pageTitle);
  useAgentContextSource(readPageContext, {
    enabled: !!pageTitle,
    priority: -2,
  });
  const shortcut = workbenchShortcutLabel(shortcuts.commands);

  const items = {
    workspace: (
      <div className="flex min-w-0 max-w-[55%] items-center gap-1 text-sm text-muted">
        <ThemedSelect
          fitContent
          singleLineOptions
          search={{
            placeholder: t("sidebar.searchProjects"),
            clear: t("sidebar.clearProjectSearch"),
            noResults: t("sidebar.noMatchingProjects"),
          }}
          optionIcon={(value) => {
            const Icon = byValue.get(value)?.remote ? Monitor : Folder;
            return (
              <Icon
                size={14}
                className="shrink-0 text-muted"
                aria-hidden="true"
              />
            );
          }}
          optionTrailing={(value) => {
            const item = byValue.get(value);
            if (!item || counts.get(item.name) === 1) return null;
            return (
              <span className="ml-auto max-w-56 truncate text-xs text-muted">
                {compactHomePath(item.path)}
              </span>
            );
          }}
          aria-label={t("sidebar.switchProject")}
          title={
            activeRemote?.path ??
            (selectedProject
              ? compactHomePath(selectedProject.path)
              : t("sidebar.openProjectHint"))
          }
          value={activeRemote?.url ?? selectedProject?.id ?? ""}
          disabled={!choices.length}
          onOpen={refreshHerdrSessions}
          onOptionContextMenu={(event, id) => {
            const project = byValue.get(id);
            if (project) void showProjectPathMenu(event, project.path, t);
          }}
          optionAction={(id) => {
            const target = projects.find((item) => item.id === id);
            return target
              ? {
                  label: t("worktree.removeProject", { name: target.name }),
                  icon: <Trash2 size={14} aria-hidden="true" />,
                  onSelect: () => setRemoveTarget(target),
                }
              : undefined;
          }}
          onChange={(event) => {
            const next = byValue.get(event.target.value);
            if (!next) return;
            if (next.remote) {
              void navigate(next.value, { state: { preserveSidebar: true } });
            } else if (next.value !== selectedProject?.id) {
              selection.openWorktree(next.value, next.path);
            }
          }}
          leadingIcon={
            <img
              src="/icons/app-mark.svg"
              alt=""
              draggable={false}
              className="h-5 w-5 shrink-0"
            />
          }
          className="flex h-6 min-w-0 gap-1.5 rounded border-transparent bg-transparent px-1 py-0 text-xs text-muted hover:bg-surface-hover hover:text-secondary"
        >
          {!selectedProject && (
            <option hidden value="">
              {t("app.name")}
            </option>
          )}
          {choices.map((item) => (
            <option
              key={item.value}
              value={item.value}
              title={item.path}
              data-search={item.path + "\n" + compactHomePath(item.path)}
            >
              {item.name}
            </option>
          ))}
        </ThemedSelect>
        {selectedProject && <WorktreeCheckoutSwitcher />}
        {selectedProject && vscodePath && (
          <OpenProjectInVscode key={vscodePath} path={vscodePath} />
        )}
      </div>
    ),
    commands: (
      <button
        type="button"
        onClick={onOpenCommands}
        aria-label={t("titleBar.searchCommands")}
        title={`${t("commandPalette.placeholder")} (${shortcut})`}
        className="mx-auto flex h-6 w-[38%] max-w-[400px] min-w-0 flex-1 items-center gap-2 rounded-md border border-border-subtle bg-surface/60 px-2 text-xs text-muted transition-colors hover:border-border hover:bg-surface-hover hover:text-secondary outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <Search className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-center">{title}</span>
        <kbd
          className="shrink-0 font-sans text-xs text-faint"
          aria-hidden="true"
        >
          {shortcut}
        </kbd>
      </button>
    ),
    help: (
      <Link
        to="/help"
        title={t("help.pageTitle")}
        aria-label={t("help.pageTitle")}
        className="app-button-ghost shrink-0 rounded p-1"
      >
        <CircleHelp className="h-3.5 w-3.5" aria-hidden="true" />
      </Link>
    ),
    settings: (
      <Link
        to="/settings"
        title={t("sidebar.settings")}
        aria-label={t("sidebar.settings")}
        className="app-button-ghost shrink-0 rounded p-1"
      >
        <Settings className="h-3.5 w-3.5" aria-hidden="true" />
      </Link>
    ),
    refresh: (
      <button
        type="button"
        onClick={onRefresh}
        title={t("common.refresh")}
        aria-label={t("common.refresh")}
        className="app-button-ghost shrink-0 rounded p-1"
      >
        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    ),
  };
  const renderModule = (slot: string) => {
    const id = slot.slice(7);
    const feature = featureModules.find((entry) => entry.id === id);
    const builtin = Object.hasOwn(workbenchModules, id)
      ? workbenchModules[id as BuiltinModule]
      : undefined;
    const itemClass = "app-button-ghost shrink-0 rounded p-1";
    const title = feature
      ? t(feature.sidebar.labelKey)
      : builtin && "label" in builtin
        ? t(builtin.label)
        : id;
    const Icon = feature?.sidebar.icon;
    const icon = Icon ? (
      <Icon className="h-3.5 w-3.5" />
    ) : builtin && "icon" in builtin && builtin.icon === "applications" ? (
      <ApplicationManagementIcon className="h-3.5 w-3.5" />
    ) : builtin && "icon" in builtin && builtin.icon === "chart-column" ? (
      <ChartColumn className="h-3.5 w-3.5" aria-hidden="true" />
    ) : builtin && "icon" in builtin ? (
      <span aria-hidden="true" className={`codicon codicon-${builtin.icon}`} />
    ) : null;
    if (builtin && "path" in builtin)
      return (
        <Link
          to={builtin.path}
          aria-label={title}
          title={title}
          className={itemClass}
        >
          {icon}
        </Link>
      );
    return (
      <button
        type="button"
        aria-label={title}
        title={title}
        className={itemClass}
        onClick={() => sidebarVisibility?.openSidebarPanel?.(id)}
      >
        {icon}
      </button>
    );
  };
  return (
    <>
      <header
        data-tauri-drag-region
        className="relative z-50 flex h-[var(--app-titlebar-height)] shrink-0 items-center justify-between gap-3 bg-bg-secondary pr-2 select-none"
        style={{ paddingLeft: "calc(80px / var(--app-scale))" }}
      >
        {layout.toolbar.map((id) => (
          <Fragment key={id}>
            {Object.hasOwn(items, id)
              ? items[id as keyof typeof items]
              : id.startsWith("module:")
                ? renderModule(id)
                : null}
          </Fragment>
        ))}
        {agentSidebar && (
          <button
            type="button"
            title={t(
              agentSidebar.visible ? "agentSidebar.hide" : "agentSidebar.show",
            )}
            aria-label={t("agentSidebar.toggle")}
            aria-expanded={agentSidebar.visible}
            aria-controls={
              agentSidebar.taskLaunchSelected
                ? agentSidebar.taskLaunchId
                : agentSidebar.request
                  ? agentSidebar.panelId
                  : undefined
            }
            disabled={agentSidebar.taskLaunchVisible && agentSidebar.busy}
            className={`app-button-ghost shrink-0 rounded p-1${agentSidebar.visible ? " bg-surface-active text-primary" : ""}`}
            onClick={(event) => {
              if (agentSidebar.visible) agentSidebar.hide();
              else if (agentSidebar.taskLaunchSelected || agentSidebar.request)
                agentSidebar.show(event.currentTarget);
              else if (agentSidebar.taskLaunchAvailable && !agentSidebar.busy)
                agentSidebar.openTaskLaunch(event.currentTarget);
              else
                agentSidebar.open(
                  agentSidebar.readContext(key) ?? readPageContext(),
                  event.currentTarget,
                );
            }}
          >
            <PanelRight size={16} aria-hidden="true" />
          </button>
        )}
      </header>
      <RemoveProjectDialog
        project={removeTarget}
        onClose={() => setRemoveTarget(null)}
      />
    </>
  );
}
