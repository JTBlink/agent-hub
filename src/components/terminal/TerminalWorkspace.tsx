import { ConfirmDialog } from "../ConfirmDialog";
import { useActiveShotPane } from "../../hooks/useShotAttachment";
import {
  isHerdrCoreTarget,
  isHerdrTuiTarget,
} from "../../integrations/herdr/contracts";
import { useCoreTerminalActions } from "./useCoreTerminalActions";
import { usePaneChat } from "./usePaneChat";
import { TerminalTabPanes } from "./TerminalTabPanes";
import {
  selectedTerminalPaneId,
  terminalPaneProps,
  terminalSplitTarget,
} from "./terminalPaneProps";
import { usePreviewAgentTerminal } from "./usePreviewAgentTerminal";
import {
  splitTerminalPane,
  terminalPaneBounds,
} from "../../lib/terminalPaneLayout";
import { createPortal } from "react-dom";
import { SidebarVisibilityContext } from "../../hooks/sidebarVisibility";
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { terminalTaskRequest } from "../../lib/taskContext";
import { getErrorMessage } from "../../lib/error";
import type { Project, ToolInfo } from "../../lib/tauri";
import { TerminalProjectSelect } from "./TerminalProjectSelect";
import { type PaneControl } from "./TerminalPane";
import { herdrEnabled, useHerdrShortcut } from "@app/herdr";
import { cn } from "../../utils";
import { projectWorkspaceRoute, worktreeUrl } from "../../lib/worktreeApi";
import {
  terminalScopeKey,
  createTerminalPane,
  TERMINAL_PANE_LIMIT,
  type TerminalTab as Tab,
} from "../../lib/terminalLayout";
import {
  useTerminalLayout,
  type TerminalStartupState,
} from "./useTerminalLayout";
import { TerminalTabBarActions } from "./TerminalTabBarActions";
import { hasSharedHerdrTab, terminalTabLabel } from "../../lib/terminalTabName";
import {
  useCoreTerminalSync,
  useOwnedCorePanes,
  type CoreSnapshot,
} from "./useCoreTerminalSync";
import { TerminalTabs } from "./TerminalTabs";
import { TerminalToolbar } from "./TerminalToolbar";
import { useActiveWorkspace } from "../../hooks/useActiveWorkspace";
import { TerminalStatus } from "./TerminalStatus";
import { TerminalTaskContextPanel } from "./TerminalTaskContextPanel";
import { TerminalNewMenu } from "./TerminalNewMenu";
import { installedTerminalAgents } from "../../lib/terminalAgents";
import { herdrAgents, herdrNavigation } from "@app/herdr";
import { useTerminalTaskRequest } from "./useTerminalTaskRequest";
import { useHerdrAttachment } from "@app/herdr";
import {
  useTerminalRunRequests,
  terminalScriptRequest,
} from "./useTerminalRunRequests";
import { setActiveHerdrTerminal } from "../../lib/activeHerdrTerminal";
import { TerminalWorkspaceTools } from "./TerminalWorkspaceTools";
import { useSessionTabs } from "./useSessionTabs";
import { useDevelopmentTabs } from "./useDevelopmentTabs";
import { useTerminalTabCreation } from "./useTerminalTabCreation";
import { useAgentContextSource } from "../../hooks/useAgentSidebar";
import { workbenchAgentRequest } from "../../lib/agentSidebarContext";

interface Props {
  projects: Project[];
  tools?: readonly ToolInfo[];
  shown?: boolean;
  projectsReady?: boolean;
  toolbar?: ReactNode;
  toolbarEnd?: ReactNode;
  onProjectSkills?: () => void;
  onNewMarkdown?: () => void;
  extraTabs?: ReactNode;
  content?: ReactNode;
  onSelectTerminal?: () => void;
  onStartupStateChange?: (state: TerminalStartupState) => void;
}

export function TerminalWorkspace({
  projects,
  tools = [],
  shown = true,
  projectsReady = true,
  toolbar,
  toolbarEnd,
  onProjectSkills,
  onNewMarkdown,
  extraTabs,
  content,
  onSelectTerminal,
  onStartupStateChange,
}: Props) {
  const { t } = useTranslation();
  const sidebarVisibility = useContext(SidebarVisibilityContext);
  const statusContainer = sidebarVisibility?.statusContainer;
  const location = useLocation();
  const navigate = useNavigate();
  const activeWorkspace = useActiveWorkspace(projects);
  const gitPage = location.pathname === "/git";
  const workspace =
    projectWorkspaceRoute(location.pathname, location.search) ??
    (gitPage && activeWorkspace.project
      ? {
          projectId: activeWorkspace.project.id,
          worktreePath: activeWorkspace.path,
        }
      : null);
  const scopedProject = workspace?.projectId;
  const scopedPath = workspace
    ? (workspace.worktreePath ??
      projects.find((project) => project.id === scopedProject)?.path)
    : undefined;
  const legacy = location.pathname === "/terminal";
  const workspaceVisible = legacy || gitPage || !!workspace;
  const visible = shown && workspaceVisible;
  const panelVisible = workspaceVisible && (shown || !!content);
  const [projectId, setProjectId] = useState("");
  const restoreShared =
    !terminalScriptRequest(location.state) &&
    !terminalTaskRequest(location.state) &&
    !herdrNavigation(location.state);
  const coreSnapshot = useRef<CoreSnapshot | null>(null);
  const {
    tabs,
    scopedTabs,
    setTabs,
    renameTab,
    activeIds,
    setActiveIds,
    ready,
    initializingCheckout,
    startupReady,
    error: restoreError,
    retry,
    rememberActive,
  } = useTerminalLayout(projects, projectsReady, {
    projectId: scopedProject,
    path: scopedPath,
    initialize: visible && restoreShared,
    restoreShared,
    coreSnapshot,
  });
  useEffect(() => {
    onStartupStateChange?.({ ready: startupReady, error: restoreError, retry });
  }, [startupReady, restoreError, retry, onStartupStateChange]);
  const scopeKey = workspace ? terminalScopeKey(scopedProject, scopedPath) : "";
  const activeId = activeIds[scopeKey] ?? "";
  const setActiveId = (id: string) => {
    rememberActive(id);
    setActiveIds((previous) => ({ ...previous, [scopeKey]: id }));
  };
  const controls = useRef(new Map<string, PaneControl>());
  const { owned, onCoreReady } = useOwnedCorePanes();
  const sessionStrip = useSessionTabs(
    scopedTabs,
    activeId,
    owned,
    scopeKey,
    setActiveId,
  );
  const refreshCoreTabs = useCoreTerminalSync(
    visible,
    scopedTabs,
    setTabs,
    owned,
    ready && herdrEnabled && scopedProject && scopedPath
      ? {
          projectId: scopedProject,
          path: scopedPath,
          session: sessionStrip.session,
          workspaceId: sessionStrip.workspaceId,
        }
      : undefined,
    coreSnapshot,
  );
  const activeTarget = useRef<PaneControl | null>(null);
  const tabsRef = useRef(tabs);
  useLayoutEffect(() => {
    tabsRef.current = tabs;
  }, [tabs]);
  usePreviewAgentTerminal({
    ready,
    projects,
    tools,
    projectId: scopedProject,
    path: scopedPath,
    tabs: tabsRef,
    controls,
    setTabs,
  });
  const initialized = useRef(false);
  const [bridgeError, setBridgeError] = useState("");
  const [contextVisible, setContextVisible] = useState(false);
  const [zoomedPane, setZoomedPane] = useState("");
  useHerdrAttachment({
    ready,
    visible,
    projectId: scopedProject,
    path: scopedPath,
    tabs: tabsRef,
    setTabs,
    setActiveIds,
    activeId,
    controls,
    rememberActive,
    initializedRef: initialized,
    onError: setBridgeError,
    onSelectTerminal,
  });
  useTerminalTaskRequest({
    ready,
    visible,
    projectId: scopedProject,
    path: scopedPath,
    projects,
    tabs: tabsRef,
    setTabs,
    setActiveIds,
    initializedRef: initialized,
    onError: setBridgeError,
    setProjectId,
    setContextVisible,
  });

  useTerminalRunRequests({
    ready,
    projectId: scopedProject,
    path: scopedPath,
    tabs: tabsRef,
    setTabs,
    setActiveId,
    onSelectTerminal,
    onError: setBridgeError,
  });

  const recent = projects.reduce<Project | undefined>(
    (latest, project) =>
      !latest || (project.visited_at ?? 0) > (latest.visited_at ?? 0)
        ? project
        : latest,
    undefined,
  );
  const selected = projectId || recent?.id || "";
  useEffect(() => {
    if (
      !visible ||
      !ready ||
      !legacy ||
      // The sidebar resolves its first workspace after the initial HC snapshot.
      location.state?.openFirstSpace ||
      tabs.length ||
      terminalTaskRequest(location.state) ||
      herdrNavigation(location.state)
    )
      return;
    const request: unknown = location.state;
    const requestedId =
      typeof request === "object" &&
      request !== null &&
      "projectId" in request &&
      typeof request.projectId === "string"
        ? request.projectId
        : undefined;
    const requested = projects.find((project) => project.id === requestedId);
    navigate(requested ? worktreeUrl(requested.id, requested.path) : "/", {
      replace: true,
    });
  }, [visible, ready, legacy, tabs.length, location.state, projects, navigate]);
  const { visibleTabs, active, hideService, revealService, closing } =
    useDevelopmentTabs(sessionStrip, activeId, setTabs, setActiveId);
  const displayedId = active?.id ?? "";
  const chat = usePaneChat(
    tabs,
    visible ? active : undefined,
    projects,
    controls,
  );
  const terminalVisible = visible && !chat?.content;
  useAgentContextSource(
    () => {
      const project = projects.find(
        ({ id }) => id === (active?.projectId ?? scopedProject),
      );
      const request = workbenchAgentRequest(
        project,
        active?.worktreePath ?? scopedPath ?? project?.path,
        t,
        gitPage ? "git" : "terminal",
        gitPage ? "Git" : t("terminal.title"),
      );
      if (!active) return request;
      const appearance = active.corePaneAppearance?.[active.activePane];
      const agent = appearance ? appearance.agent : active.agent;
      const agentLabel =
        herdrAgents.find(({ id }) => id === agent)?.label ?? agent;
      const name = terminalTabLabel(
        active,
        visibleTabs.indexOf(active),
        (workspace ? undefined : project?.name) || t("terminal.title"),
      );
      return {
        ...request,
        id: `terminal:${active.id}:${active.activePane}`,
        subject: name,
        sections: [
          ...(request.sections ?? []),
          {
            id: "terminal",
            title: t("agentSidebar.activeTerminal"),
            fields: [
              { label: t("terminal.title"), value: name },
              ...(agentLabel
                ? [{ label: t("agentSidebar.agent"), value: agentLabel }]
                : []),
            ],
          },
        ],
      };
    },
    { enabled: visible },
  );
  const bounds = new Map(tabs.map((tab) => [tab.id, terminalPaneBounds(tab)]));
  const count = tabs.reduce((sum, tab) => sum + tab.panes.length, 0);
  useLayoutEffect(() => {
    activeTarget.current =
      terminalVisible && active
        ? (controls.current.get(active.activePane) ?? null)
        : null;
  }, [active, terminalVisible]);
  useLayoutEffect(() => {
    if (visible && active) rememberActive(active.id);
  }, [visible, active, rememberActive]);
  useActiveShotPane(activeTarget, terminalVisible ? active : undefined);
  const herdr = useHerdrShortcut(() => activeTarget.current, terminalVisible);
  const activeHerdrTarget = herdrEnabled
    ? (active?.paneAttachments?.[active.activePane]?.target ??
      active?.herdrTarget ??
      active?.herdrTab?.target)
    : undefined;
  useLayoutEffect(() => {
    setActiveHerdrTerminal(terminalVisible ? activeHerdrTarget : undefined);
  }, [terminalVisible, activeHerdrTarget]);
  useLayoutEffect(() => () => setActiveHerdrTerminal(undefined), []);
  const coreActive = isHerdrCoreTarget(activeHerdrTarget);
  const [inlineHerdrPanes, setInlineHerdrPanes] = useState<string[]>([]);
  const coreActions = useCoreTerminalActions(
    setTabs,
    setActiveId,
    setBridgeError,
    active?.id,
    controls,
    tabs,
    refreshCoreTabs,
    closing.mark,
  );
  const openHerdrTerminal = (
    opened: import("../../integrations/herdr/contracts").HerdrOpenedWorkspace,
  ) => {
    onSelectTerminal?.();
    navigate(worktreeUrl(opened.project_id, opened.path), {
      state: { preserveSidebar: true, herdrAttachment: opened },
    });
  };
  const launchProject = scopedProject || selected;
  const launchPath =
    scopedPath ??
    projects.find((project) => project.id === launchProject)?.path;
  const canAdd = ready && !!launchProject && count < TERMINAL_PANE_LIMIT;
  const handoffAgents =
    canAdd && !/^Win/.test(navigator.platform)
      ? installedTerminalAgents(tools)
      : [];
  const [selectionRevision, setSelectionRevision] = useState(0);
  const { add, handoff, quickLaunch, hasFocusedPane } = useTerminalTabCreation({
    target: launchProject,
    path: launchPath,
    coreSession: coreActive
      ? activeHerdrTarget?.session
      : active
        ? undefined
        : sessionStrip.session,
    canAdd,
    ready,
    activeTarget,
    activeTab: active,
    tabs: tabsRef,
    controls,
    initialized,
    onSelectTerminal,
    openHerdrTerminal,
    closeForHandoff: coreActions.closeForHandoff,
    setTabs,
    setActiveId: (id) => {
      setActiveId(id);
      setSelectionRevision((revision) => revision + 1);
    },
    onError: setBridgeError,
  });
  const canSplit = (tab: Tab, pane = tab.activePane) => {
    const target = terminalSplitTarget(tab, pane, owned);
    return (
      ready &&
      // A local split inherits the tab's launch and would start another Agent.
      (!tab.agent || isHerdrCoreTarget(target)) &&
      !tab.development &&
      !isHerdrTuiTarget(target) &&
      count < TERMINAL_PANE_LIMIT
    );
  };
  const split = (
    direction: Tab["direction"],
    tab = active,
    pane = tab?.activePane,
  ) => {
    if (!tab || !pane || !canSplit(tab, pane)) return;
    setZoomedPane("");
    const target = terminalSplitTarget(tab, pane, owned);
    if (isHerdrCoreTarget(target)) {
      void coreActions.run({ ...tab, activePane: pane }, direction);
      return;
    }
    const newPane = createTerminalPane();
    setTabs((previous) =>
      previous.map((item) =>
        item.id === tab.id && item.panes.includes(pane)
          ? splitTerminalPane({ ...item, activePane: pane }, newPane, direction)
          : item,
      ),
    );
  };
  const toggleZoom = (pane: string) =>
    setZoomedPane((value) => (value === pane ? "" : pane));
  const { close } = coreActions;
  const [requestedId, setRequestedId] = useState<string>();
  const lastTab = visibleTabs.length === 1 ? visibleTabs[0] : undefined;
  // A pending close temporarily removes the tab from the strip.
  const requested =
    panelVisible &&
    requestedId &&
    (lastTab?.id === requestedId || closing.ids.includes(requestedId))
      ? tabs.find((tab) => tab.id === requestedId)
      : undefined;
  if (requestedId && !requested) setRequestedId(undefined);
  const requestClose = async (tab: Tab, pane?: string) => {
    if (
      !tab.development &&
      lastTab?.id === tab.id &&
      (!pane || tab.panes.length === 1)
    ) {
      setBridgeError("");
      setRequestedId(tab.id);
      return false;
    }
    return closePane(tab, pane);
  };
  const closePane = async (tab: Tab, pane?: string) => {
    if (!tab.development) return close(tab, pane);
    hideService(tab);
    return true;
  };
  const selectSession = (tab: Tab) => {
    onSelectTerminal?.();
    revealService(tab);
    rememberActive(tab.id);
    setActiveIds((previous) => ({
      ...previous,
      [terminalScopeKey(
        tab.projectId,
        tab.worktreePath ??
          projects.find((project) => project.id === tab.projectId)?.path,
      )]: tab.id,
    }));
    navigate(worktreeUrl(tab.projectId, tab.worktreePath));
  };
  const statusBar = (
    <TerminalStatus
      paneId={selectedTerminalPaneId(active, owned)}
      message={
        projects.find((project) => project.id === scopedProject)?.name ||
        t("terminal.title")
      }
      error={!!bridgeError}
      notice={bridgeError || herdr.notice}
    />
  );
  return (
    <section
      aria-label={t("terminal.title")}
      hidden={!panelVisible}
      className={
        panelVisible
          ? cn("relative flex min-h-0 min-w-0 flex-1 flex-col")
          : "hidden"
      }
    >
      {requested && (
        <ConfirmDialog
          open
          title={t("terminal.closeLastTab")}
          message={t("terminal.closeLastTabMessage", {
            name: terminalTabLabel(requested, 0, t("terminal.title")),
            total: requested.panes.length,
          })}
          confirmLabel={t("common.confirm")}
          onClose={() => setRequestedId(undefined)}
          onConfirm={async () => {
            if (!(await close(requested))) return false;
          }}
        >
          {bridgeError && <div role="alert">{bridgeError}</div>}
        </ConfirmDialog>
      )}
      {toolbar ?? (
        <TerminalToolbar>
          <TerminalTabs
            {...coreActions.tabOrder}
            onRename={(tab, name) => {
              if (hasSharedHerdrTab(tab)) void coreActions.rename(tab, name);
              else renameTab(tab, name);
            }}
            tabs={visibleTabs}
            projects={projects}
            activeId={shown ? displayedId : ""}
            selectionRevision={selectionRevision}
            scoped={!!workspace}
            onNew={
              canAdd
                ? (tab) => {
                    if (
                      hasSharedHerdrTab(tab) ||
                      isHerdrCoreTarget(
                        terminalPaneProps(tab, tab.activePane).herdrTarget,
                      )
                    ) {
                      onSelectTerminal?.();
                      void coreActions.run(tab);
                    } else
                      add(undefined, undefined, undefined, false, {
                        source: "tab_menu",
                      });
                  }
                : undefined
            }
            onClose={requestClose}
            onSelect={(tab) => {
              onSelectTerminal?.();
              setActiveId(tab.id);
              setProjectId(tab.projectId);
            }}
          >
            {extraTabs}
            <TerminalNewMenu
              tools={tools}
              disabled={!canAdd}
              onNew={add}
              onHerdr={
                herdrEnabled
                  ? (agent, schemeId, schemeName) =>
                      add(agent, schemeId, schemeName, true)
                  : undefined
              }
              onNewMarkdown={onNewMarkdown}
              onHerdrSettings={
                herdrEnabled
                  ? () =>
                      sidebarVisibility?.openSidebarPanel?.("herdr", "settings")
                  : undefined
              }
            />
          </TerminalTabs>
          {!workspace && (
            <TerminalProjectSelect projects={projects} selected={selected} />
          )}
          <TerminalTabBarActions
            tabs={tabs.filter((tab) => !closing.ids.includes(tab.id))}
            projects={projects}
            activeId={shown ? displayedId : ""}
            onSelect={selectSession}
            onClose={(tab) =>
              tab.development ? close(tab) : requestClose(tab)
            }
            contextTitle={shown ? active?.context?.title : undefined}
            onToggleContext={() => setContextVisible((value) => !value)}
            panel={{
              showTerminalActions: shown,
              onProjectSkills,
              hasTerminal: shown && !!active && !active.agent,
              herdrBusy: herdr.busy,
              updateVersion: herdr.update?.has_update
                ? herdr.update.latest_version
                : undefined,
              onHerdrUpgrade: () => void herdr.upgrade(),
            }}
          >
            {toolbarEnd}
          </TerminalTabBarActions>
        </TerminalToolbar>
      )}
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {content}
          <div
            hidden={!shown}
            className={
              shown ? "relative flex min-h-0 min-w-0 flex-1 flex-col" : "hidden"
            }
          >
            {restoreError && (
              <div
                role="alert"
                className="flex items-center gap-2 px-2 py-1 text-xs text-danger"
              >
                <span className="min-w-0 flex-1">{restoreError}</span>
                <button
                  type="button"
                  className="app-button-ghost"
                  onClick={retry}
                >
                  {t("common.retry")}
                </button>
              </div>
            )}
            {!active && (
              <div
                role="status"
                className="flex flex-1 items-center justify-center text-sm text-muted"
              >
                {t(
                  !ready
                    ? "common.loading"
                    : count >= TERMINAL_PANE_LIMIT
                      ? "worktree.terminalLimit"
                      : initializingCheckout
                        ? "terminal.restoring"
                        : "terminal.chooseProject",
                )}
              </div>
            )}
            {tabs.map((tab) => (
              <div
                key={tab.id}
                role="tabpanel"
                aria-label={
                  projects.find((project) => project.id === tab.projectId)
                    ?.name || t("terminal.title")
                }
                hidden={tab.id !== displayedId || !scopedTabs.includes(tab)}
                className={cn(
                  tab.id === displayedId && scopedTabs.includes(tab)
                    ? "flex"
                    : "hidden",
                  "relative min-h-0 flex-1",
                )}
              >
                <TerminalTabPanes
                  chat={displayedId === tab.id ? chat : undefined}
                  tab={tab}
                  bounds={bounds.get(tab.id)}
                  zoomedPane={zoomedPane}
                  visible={visible && displayedId === tab.id}
                  controls={controls}
                  activeTarget={activeTarget}
                  setTabs={setTabs}
                  close={requestClose}
                  split={split}
                  handoffAgents={tab.development ? [] : handoffAgents}
                  onHandoff={handoff}
                  canSplit={(pane) => canSplit(tab, pane)}
                  toggleZoom={toggleZoom}
                  paneProps={terminalPaneProps}
                  onCoreReady={onCoreReady}
                  onHerdrActivity={(pane, running) =>
                    setInlineHerdrPanes((previous) =>
                      running === previous.includes(pane)
                        ? previous
                        : running
                          ? [...previous, pane]
                          : previous.filter((id) => id !== pane),
                    )
                  }
                />
              </div>
            ))}
            {contextVisible && active?.context && (
              <TerminalTaskContextPanel
                context={active.context}
                onClose={() => setContextVisible(false)}
                onDismiss={() => {
                  setContextVisible(false);
                  controls.current.get(active.activePane)?.focus();
                }}
                onError={(error) =>
                  setBridgeError(getErrorMessage(error, t("common.error")))
                }
              />
            )}
            {statusContainer
              ? visible && createPortal(statusBar, statusContainer)
              : visible && (bridgeError || herdr.notice) && statusBar}
          </div>
        </div>
        {panelVisible && !chat?.content && (
          <TerminalWorkspaceTools
            active={visible ? active : undefined}
            target={visible ? activeHerdrTarget : undefined}
            core={visible && coreActive}
            inline={!!active && inlineHerdrPanes.includes(active.activePane)}
            current={() => activeTarget.current}
            onNew={(tab) => void coreActions.run(tab)}
            onSplit={split}
            onSidebar={herdr.toggleSidebar}
            sidebarOpen={herdr.sidebarOpen}
            onError={setBridgeError}
            onOpen={openHerdrTerminal}
            close={coreActive || active?.agent ? closePane : requestClose}
            zoomedPane={zoomedPane}
            toggleZoom={toggleZoom}
            canSplit={canSplit}
            toolbar={{
              tools,
              projects,
              projectId: launchProject,
              worktreePath: launchPath,
              canAdd: canAdd || (ready && !!active),
              onLaunch: quickLaunch,
              hasFocusedPane,
            }}
          />
        )}
      </div>
    </section>
  );
}
