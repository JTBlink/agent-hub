import { ShotPermissionDialog } from "../features/quickShot/ShotPermissionDialog";
import { useShotShortcut } from "../features/quickShot/useShotShortcut";
import { useShotAttachment } from "../hooks/useShotAttachment";
import { EDITOR_PATH } from "../lib/droppedFiles";
import { DroppedFileEditors } from "./worktree/DroppedFileEditors";
import { featureSettingsPath } from "../lib/featureSettingsNavigation";
import { embeddedAgentDeliveryAdapter } from "../lib/previewAgentDelivery";
import { PreviewHost } from "../features/preview/PreviewHost";
import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Loader2 } from "lucide-react";
import type { TerminalStartupState } from "./terminal/useTerminalLayout";
import { BotIcon } from "./BotIcon";
import { productConfig } from "@app/product";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { AddProjectDialog } from "./AddProjectDialog";
import { useApplicationMenu } from "../hooks/useApplicationMenu";
import { useExternalProjectOpens } from "../hooks/useExternalProjectOpens";
import { SidebarVisibilityContext } from "../hooks/sidebarVisibility";
import { currentTool } from "../features/toolbox/routes";
import { ToolboxOpener } from "../features/toolbox/Toolbox";
import { Sidebar } from "./Sidebar";
import { StatusBanner } from "./StatusBanner";
import { CommandPalette } from "./CommandPalette";
import { useApp } from "../context/AppContext";
import { useTranslation } from "react-i18next";
import { WindowTitleBar } from "./WindowTitleBar";
import { ProjectWorkspace } from "./worktree/ProjectWorkspace";
import {
  awaitsWorkspaceSelection,
  projectCheckoutRoute,
  projectWorkspaceRoute,
  worktreeUrl,
} from "../lib/worktreeApi";
import { cn } from "../utils";
import { WorkspaceFilesProvider } from "./worktree/WorkspaceFilesContext";
import { WorkbenchStatusBar } from "./statusbar/WorkbenchStatusBar";
import { readTerminalLayout } from "../lib/terminalLayout";
import { listenWorkspaceEvent } from "../lib/workspaceWindow";
import type { SidebarPanelRequest } from "../lib/sidebarSections";

import {
  matchesWorkbenchShortcut,
  useWorkbench,
  workbenchModules,
  workbenchPath,
} from "../app/product/workbench";
import { applyProductTextSize } from "../lib/textScale";
import {
  AgentSidebarContext,
  useAgentSidebarController,
} from "../hooks/useAgentSidebar";
import { TaskLaunchSidebarSlot } from "./AgentSidebarFrame";

const AgentSidebar = lazy(() =>
  import("./AgentSidebar").then(({ AgentSidebar }) => ({
    default: AgentSidebar,
  })),
);

export function Layout() {
  const { layout, appearance, shortcuts } = useWorkbench();
  const { t } = useTranslation();
  const {
    appError,
    refreshAppData,
    refreshProjects,
    loading,
    projects,
    tools,
  } = useApp();
  const agentSidebar = useAgentSidebarController();
  const { permissionOpen, closePermission } = useShotShortcut();
  useShotAttachment();
  const [started, setStarted] = useState(false);
  const [startup, setStartup] = useState<TerminalStartupState | null>(null);
  const [initialTerminals] = useState(readTerminalLayout);
  const location = useLocation();
  const { pathname, search } = location;
  const awaitingSelection = awaitsWorkspaceSelection(location);
  const welcomeReady =
    pathname === "/" &&
    (awaitingSelection ||
      !initialTerminals.tabs.some((tab) =>
        projects?.some((project) => project.id === tab.projectId),
      ));
  // Initial hydration is one-shot; normal refreshes keep the current page mounted.
  if (!started && !loading && (startup?.ready || welcomeReady))
    setStarted(true);
  const currentTerminalLayout = readTerminalLayout();
  const currentTerminal = currentTerminalLayout.tabs.find(
    (tab) => tab.id === currentTerminalLayout.lastActiveId,
  );
  const workspacePath =
    currentTerminal?.worktreePath ??
    projects.find((project) => project.id === currentTerminal?.projectId)?.path;
  const navigate = useNavigate();
  const choseStartPage = useRef(false);
  useEffect(() => {
    if (choseStartPage.current || !started) return;
    choseStartPage.current = true;
    const start = layout.startPath ?? workbenchPath(layout.startPage);
    if (welcomeReady && !awaitingSelection && start && start !== "/")
      void navigate(start, { replace: true });
  }, [
    started,
    welcomeReady,
    awaitingSelection,
    layout.startPage,
    layout.startPath,
    navigate,
  ]);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.productAccent = appearance.accent;
    root.dataset.productPalette = appearance.palette ?? "";
    applyProductTextSize(appearance.textSize);
    return () => {
      delete root.dataset.productAccent;
      delete root.dataset.productPalette;
    };
  }, [appearance.accent, appearance.palette, appearance.textSize]);
  useEffect(() => {
    const unlisten = listenWorkspaceEvent<{ projectId: string; path: string }>(
      "workspace-open-directory",
      ({ payload }) => {
        void navigate(worktreeUrl(payload.projectId, payload.path));
      },
    );
    return () => {
      void unlisten.then((fn) => fn()).catch(console.error);
    };
  }, [navigate]);
  const hasAgent = (productConfig.features as readonly string[]).includes(
    "agent-team",
  );
  const workspacePage =
    !!projectWorkspaceRoute(pathname, search) || pathname === "/terminal";
  const projectSkillsPage =
    !!projectCheckoutRoute(pathname, search) && !workspacePage;
  const [gitSidebarVisible, setGitSidebarVisible] = useState(true);
  const [commandsOpen, setCommandsOpen] = useState(false);
  const [manageWorkspaces, setManageWorkspaces] = useState(false);
  useApplicationMenu(
    () => setCommandsOpen(true),
    () => setManageWorkspaces(true),
  );
  useExternalProjectOpens();
  const [workspaceTools, setWorkspaceTools] = useState<HTMLDivElement | null>(
    null,
  );
  const [sidebarContainer, setSidebarContainer] =
    useState<HTMLDivElement | null>(null);
  const [routeSidebarContainer, setRouteSidebarContainer] =
    useState<HTMLDivElement | null>(null);
  const [statusContainer, setStatusContainer] = useState<HTMLDivElement | null>(
    null,
  );
  const [branchContainer, setBranchContainer] = useState<HTMLDivElement | null>(
    null,
  );
  const [resourcePanelVisible, setResourcePanelVisible] = useState(false);
  const [panelRequest, setPanelRequest] = useState<SidebarPanelRequest | null>(
    null,
  );
  const discoveryPage = pathname === "/discover" || pathname === "/install";
  const remoteHerdrPage = pathname.startsWith("/herdr/remote/");
  const fullHeightPage =
    pathname === EDITOR_PATH ||
    projectSkillsPage ||
    remoteHerdrPage ||
    discoveryPage ||
    pathname === workbenchModules.messages.path ||
    pathname === workbenchModules["agent-team"].path ||
    pathname === workbenchModules.workflows.path ||
    pathname === workbenchModules.applications.path ||
    pathname === "/preview" ||
    pathname === "/settings" ||
    pathname === featureSettingsPath ||
    pathname === "/backup/diff" ||
    pathname === "/tasks" ||
    pathname === workbenchModules.contributions.path ||
    pathname === "/git";

  // Cmd+, to open Settings
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (matchesWorkbenchShortcut(e, shortcuts.settings)) {
        const target = e.target as HTMLElement;
        if (
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable
        )
          return;
        e.preventDefault();
        navigate("/settings");
      }
      if (matchesWorkbenchShortcut(e, shortcuts.refresh)) {
        const target = e.target as HTMLElement;
        if (
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable
        )
          return;
        e.preventDefault();
        refreshAppData();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [navigate, refreshAppData, shortcuts.settings, shortcuts.refresh]);

  const workbench = (
    <SidebarVisibilityContext.Provider
      value={{
        resourcePanelVisible,
        workspaceTools,
        setWorkspaceTools,
        workspaceEntry: hasAgent && (
          <>
            {(["messages", "agent-team"] as const).map((id) => {
              const chat = id === "messages";
              const label =
                t("agentTeam.title") +
                " · " +
                t(chat ? "agentTeam.chatMode" : "agentTeam.squad");
              return (
                <Link
                  key={id}
                  to={workbenchModules[id].path}
                  className="app-button-ghost ml-0.5 inline-flex shrink-0 items-center rounded p-1 focus-visible:ring-2 focus-visible:ring-accent"
                  title={label}
                  aria-label={label}
                >
                  <BotIcon name={chat ? "bot-chat" : "bot-team"} size={17} />
                </Link>
              );
            })}
          </>
        ),
        setGitSidebarVisible,
        setResourcePanelVisible,
        sidebarContainer,
        routeSidebarContainer,
        setRouteSidebarContainer,
        statusContainer,
        branchContainer,
        panelRequest,
        openSidebarPanel: (panel, view, options) =>
          setPanelRequest((previous) => ({
            id: (previous?.id ?? 0) + 1,
            panel,
            view,
            ...options,
          })),
      }}
    >
      <WorkspaceFilesProvider
        projects={projects}
        pathname={pathname}
        search={search}
      >
        <div
          inert={!started}
          className="relative flex h-full w-full flex-col overflow-hidden bg-background text-primary"
        >
          <WindowTitleBar
            onOpenCommands={() => setCommandsOpen(true)}
            onRefresh={() => void refreshAppData()}
          />
          <div className="relative flex min-h-0 flex-1 overflow-hidden">
            <Sidebar />
            <div
              ref={setSidebarContainer}
              hidden={
                (pathname !== "/git" && pathname !== "/settings") ||
                resourcePanelVisible ||
                (pathname === "/git" && !gitSidebarVisible)
              }
              className={cn(
                "min-h-0 shrink-0",
                (pathname === "/git" || pathname === "/settings") &&
                  !resourcePanelVisible &&
                  (pathname !== "/git" || gitSidebarVisible)
                  ? "flex"
                  : "hidden",
              )}
            />
            <div
              className={cn(
                "workbench-editor-panel relative min-w-0 flex-1 flex-col overflow-hidden mr-1",
                workspacePage || pathname === "/git" ? "hidden" : "flex",
              )}
            >
              <div
                className={cn(
                  "workbench-page-host min-h-0 flex-1",
                  pathname === "/git" ||
                    remoteHerdrPage ||
                    pathname === workbenchModules.messages.path ||
                    pathname === workbenchModules.workflows.path ||
                    pathname === "/preview" ||
                    discoveryPage ||
                    projectSkillsPage
                    ? "p-0"
                    : "p-3",
                  fullHeightPage
                    ? "flex flex-col overflow-hidden"
                    : "workbench-page-scroll overflow-y-auto",
                )}
              >
                <div
                  className={cn(
                    "workbench-page-stack flex w-full min-w-0 flex-col gap-3",
                    fullHeightPage ? "min-h-0 flex-1" : "min-h-full",
                  )}
                >
                  {appError ? (
                    <StatusBanner
                      compact
                      title={t("common.dataOutOfDate")}
                      description={appError}
                      actionLabel={t("common.retry")}
                      onAction={refreshAppData}
                      tone="danger"
                    />
                  ) : null}
                  {started && currentTool(pathname) && <ToolboxOpener />}
                  {started && pathname !== "/git" && <Outlet />}
                  {started && <DroppedFileEditors projects={projects} />}
                  {started && (
                    <PreviewHost
                      active={pathname === "/preview"}
                      deliveryAdapter={embeddedAgentDeliveryAdapter}
                      workspacePath={workspacePath}
                    />
                  )}
                </div>
              </div>
            </div>
            <ProjectWorkspace
              onStartupStateChange={setStartup}
              page={started && pathname === "/git" ? <Outlet /> : undefined}
            />
            {started && agentSidebar.request && (
              <Suspense fallback={null}>
                <AgentSidebar
                  key={agentSidebar.revision}
                  id={agentSidebar.panelId}
                  visible={
                    agentSidebar.visible && !agentSidebar.taskLaunchVisible
                  }
                  request={agentSidebar.request}
                  projects={projects}
                  tools={tools}
                  onClose={agentSidebar.hide}
                  onBusyChange={agentSidebar.setBusy}
                  onContextChange={agentSidebar.setContext}
                />
              </Suspense>
            )}
            {started && agentSidebar.taskLaunchMounted && (
              <TaskLaunchSidebarSlot
                id={agentSidebar.taskLaunchId}
                onContainer={agentSidebar.setTaskLaunchContainer}
                hidden={!agentSidebar.taskLaunchVisible}
              />
            )}
          </div>
          <WorkbenchStatusBar
            branchRef={setBranchContainer}
            statusRef={setStatusContainer}
          />
          {permissionOpen && <ShotPermissionDialog onClose={closePermission} />}
          <AddProjectDialog
            open={manageWorkspaces}
            onClose={() => setManageWorkspaces(false)}
            onAdded={async () => {
              await refreshProjects();
            }}
          />
          <CommandPalette open={commandsOpen} onOpenChange={setCommandsOpen} />
        </div>
        {!started && (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-background text-primary"
            data-tauri-drag-region
          >
            {appError || startup?.error ? (
              <div role="alert" className="max-w-lg px-4">
                <StatusBanner
                  title={t("common.dataOutOfDate")}
                  description={appError || startup?.error || ""}
                  actionLabel={t("common.retry")}
                  onAction={appError ? refreshAppData : startup?.retry}
                  tone="danger"
                />
              </div>
            ) : (
              <div
                role="status"
                className="flex items-center gap-2 text-sm text-muted"
              >
                <Loader2
                  aria-hidden="true"
                  className="h-4 w-4 animate-spin motion-reduce:animate-none"
                />
                {t("common.loading")}
              </div>
            )}
          </div>
        )}
      </WorkspaceFilesProvider>
    </SidebarVisibilityContext.Provider>
  );
  return (
    <AgentSidebarContext.Provider value={agentSidebar}>
      {workbench}
    </AgentSidebarContext.Provider>
  );
}
