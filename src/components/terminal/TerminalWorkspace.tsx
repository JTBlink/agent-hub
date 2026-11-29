import { isHerdrCoreTarget } from "../../integrations/herdr/contracts";
import { useCoreTerminalActions } from "./useCoreTerminalActions";
import { TerminalTabPanes } from "./TerminalTabPanes";
import { usePreviewAgentTerminal } from "./usePreviewAgentTerminal";
import {
  splitTerminalPane,
  removeTerminalPane,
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
import { FileText } from "lucide-react";
import { useTranslation } from "react-i18next";
import { terminalTaskRequest } from "../../lib/taskContext";
import { getErrorMessage } from "../../lib/error";
import type { Project, ToolInfo } from "../../lib/tauri";
import { TerminalProjectSelect } from "./TerminalProjectSelect";
import { type PaneControl } from "./TerminalPane";
import { TerminalPanelTools } from "./TerminalPanelTools";
import { herdrEnabled, useHerdrShortcut } from "@app/herdr";
import { useHerdrSessions } from "@app/herdr";
import { cn } from "../../utils";
import { projectWorkspaceRoute, worktreeUrl } from "../../lib/worktreeApi";
import {
  createTerminalTab as createTab,
  terminalScopeKey,
  TERMINAL_PANE_LIMIT,
  type TerminalTab as Tab,
} from "../../lib/terminalLayout";
import {
  useTerminalLayout,
  type TerminalStartupState,
} from "./useTerminalLayout";
import { TerminalSessions } from "./TerminalSessions";
import { hasSharedHerdrTab } from "../../lib/terminalTabName";
import { useCoreTerminalSync } from "./useCoreTerminalSync";
import { TerminalTabs } from "./TerminalTabs";
import { useActiveWorkspace } from "../../hooks/useActiveWorkspace";
import { TerminalStatus } from "./TerminalStatus";
import { TerminalTaskContextPanel } from "./TerminalTaskContextPanel";
import { TerminalNewMenu } from "./TerminalNewMenu";
import type { HerdrAgent } from "@app/herdr";
import { herdrNavigation } from "@app/herdr";
import { useTerminalTaskRequest } from "./useTerminalTaskRequest";
import { useHerdrAttachment } from "@app/herdr";
import {
  useTerminalRunRequests,
  terminalScriptRequest,
} from "./useTerminalRunRequests";
import { LocalTerminalTools } from "./TerminalActionBar";
import { HerdrTerminalTools } from "@app/herdr";
import { useDevelopmentTabs } from "./useDevelopmentTabs";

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
const toolbarAction = "app-button-ghost h-7 w-7 shrink-0 p-0";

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
  const {
    tabs,
    scopedTabs,
    setTabs,
    renameTab,
    activeIds,
    setActiveIds,
    ready,
    startupReady,
    error: restoreError,
    retry,
    rememberActive,
  } = useTerminalLayout(projects, projectsReady, {
    projectId: scopedProject,
    path: scopedPath,
    initialize: visible && restoreShared,
    restoreShared,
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
  const onCoreReady = useCoreTerminalSync(visible, scopedTabs, setTabs);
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
  const { visibleTabs, active, hideService, revealService } =
    useDevelopmentTabs(scopedTabs, activeId, setTabs, setActiveId);
  const displayedId = active?.id ?? "";
  const bounds = new Map(tabs.map((tab) => [tab.id, terminalPaneBounds(tab)]));
  const count = tabs.reduce((sum, tab) => sum + tab.panes.length, 0);
  useLayoutEffect(() => {
    activeTarget.current =
      visible && active
        ? (controls.current.get(active.activePane) ?? null)
        : null;
  }, [active, visible]);
  useLayoutEffect(() => {
    if (visible && active) rememberActive(active.id);
  }, [visible, active, rememberActive]);
  const herdr = useHerdrShortcut(
    () => activeTarget.current,
    `${visible}:${activeId}:${active?.activePane ?? ""}`,
    visible,
  );
  const herdrSessions = useHerdrSessions(
    visible,
    active,
    () => activeTarget.current,
    setTabs,
    tabsRef,
    setActiveId,
  );
  const activeHerdrTarget = herdrEnabled
    ? (herdrSessions.target ?? active?.herdrTarget ?? active?.herdrTab?.target)
    : undefined;
  const coreActive = isHerdrCoreTarget(activeHerdrTarget);
  const [inlineHerdrPanes, setInlineHerdrPanes] = useState<string[]>([]);
  const coreActions = useCoreTerminalActions(
    setTabs,
    setActiveId,
    setBridgeError,
    active?.id,
  );
  const add = (agent?: HerdrAgent, schemeId?: string, schemeName?: string) => {
    if (!ready || !(scopedProject || selected) || count >= TERMINAL_PANE_LIMIT)
      return;
    onSelectTerminal?.();
    initialized.current = true;
    const target = scopedProject || selected;
    const tab = createTab(
      target,
      undefined,
      scopedPath ?? projects.find((project) => project.id === target)?.path,
    );
    tab.agent = agent;
    tab.launchSchemeId = schemeId;
    tab.launchSchemeName = schemeName;
    setTabs((previous) => [...previous, tab]);
    setActiveId(tab.id);
  };
  const canAdd =
    ready && !!(scopedProject || selected) && count < TERMINAL_PANE_LIMIT;
  const canSplit = (tab: Tab) =>
    ready && !tab.agent && !tab.development && count < TERMINAL_PANE_LIMIT;
  const split = (
    direction: Tab["direction"],
    tab = active,
    pane = tab?.activePane,
  ) => {
    if (!tab || !pane || !canSplit(tab)) return;
    setZoomedPane("");
    const target =
      herdrSessions.paneProps(tab, pane).herdrTarget ??
      (pane === tab.activePane ? tab.herdrTab?.target : undefined);
    if (isHerdrCoreTarget(target)) {
      void coreActions.run({ ...tab, activePane: pane }, direction);
      return;
    }
    const newPane = crypto.randomUUID();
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
  const close = (tab: Tab, pane?: string) => {
    for (const id of pane ? [pane] : tab.panes) {
      void controls.current
        .get(id)
        ?.closeOwnedCore?.()
        .catch(() => {});
    }
    const remaining = pane ? tab.panes.filter((id) => id !== pane) : [];
    if (remaining.length) {
      setTabs((previous) =>
        previous.map((item) =>
          item.id === tab.id ? removeTerminalPane(item, pane!) : item,
        ),
      );
    } else {
      setTabs((current) => current.filter((item) => item.id !== tab.id));
      if (displayedId === tab.id)
        setActiveId(
          scopedTabs.filter((item) => item.id !== tab.id).at(-1)?.id || "",
        );
    }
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
      message={
        bridgeError ||
        herdrSessions.notice ||
        herdr.notice ||
        projects.find(
          (project) => project.id === (active?.projectId ?? scopedProject),
        )?.name ||
        t("terminal.title")
      }
      error={!!(bridgeError || herdrSessions.notice)}
      notice={bridgeError || herdrSessions.notice || herdr.notice}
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
      {toolbar ?? (
        <div className="flex h-9 shrink-0 flex-nowrap items-center overflow-x-auto gap-1 border-b border-border bg-bg-secondary px-2">
          <TerminalTabs
            onRename={(tab, name) => {
              if (hasSharedHerdrTab(tab)) void coreActions.rename(tab, name);
              else renameTab(tab, name);
            }}
            tabs={visibleTabs}
            projects={projects}
            activeId={shown ? displayedId : ""}
            scoped={!!workspace}
            onNew={
              canAdd
                ? (tab) => {
                    if (hasSharedHerdrTab(tab)) {
                      onSelectTerminal?.();
                      void coreActions.run(tab);
                    } else add();
                  }
                : undefined
            }
            onClose={(tab) => (tab.development ? hideService(tab) : close(tab))}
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
          <div className="flex shrink-0 flex-nowrap items-center gap-1 whitespace-nowrap">
            <TerminalSessions
              tabs={tabs}
              projects={projects}
              activeId={shown ? displayedId : ""}
              onSelect={selectSession}
              onClose={close}
            />
            {shown && active?.context && (
              <button
                type="button"
                className={toolbarAction}
                aria-label={t("tasks.context")}
                title={active.context.title}
                onClick={() => setContextVisible((value) => !value)}
              >
                <FileText size={15} />
              </button>
            )}
            {toolbarEnd}
            <TerminalPanelTools
              showTerminalActions={shown}
              onProjectSkills={onProjectSkills}
              key={`${visible}:${activeId}:${active?.panes.length ?? 0}`}
              hasTerminal={shown && !!active && !active.agent}
              herdrBusy={herdr.busy || herdrSessions.busy}
              updateVersion={
                herdr.update?.has_update
                  ? herdr.update.latest_version
                  : undefined
              }
              onHerdrUpgrade={() => void herdr.upgrade()}
              canSplit={
                shown &&
                ready &&
                !!active &&
                !active.agent &&
                !active.development &&
                count < TERMINAL_PANE_LIMIT
              }
              onHerdr={() => void herdrSessions.openDefault(herdr.launch)}
              onSplit={split}
            />
          </div>
        </div>
      )}
      {content}
      <div
        hidden={!shown}
        className={shown ? "relative flex min-h-0 flex-1 flex-col" : "hidden"}
      >
        {restoreError && (
          <div
            role="alert"
            className="flex items-center gap-2 px-2 py-1 text-xs text-danger"
          >
            <span className="min-w-0 flex-1">{restoreError}</span>
            <button type="button" className="app-button-ghost" onClick={retry}>
              {t("common.retry")}
            </button>
          </div>
        )}
        {!visibleTabs.length && (
          <div className="flex flex-1 items-center justify-center text-sm text-muted">
            {t(
              !ready
                ? "common.loading"
                : count >= TERMINAL_PANE_LIMIT
                  ? "worktree.terminalLimit"
                  : "terminal.chooseProject",
            )}
          </div>
        )}
        {tabs.map((tab) => (
          <div
            key={tab.id}
            role="tabpanel"
            aria-label={
              projects.find((project) => project.id === tab.projectId)?.name ||
              t("terminal.title")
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
              tab={tab}
              bounds={bounds.get(tab.id)}
              zoomedPane={zoomedPane}
              visible={visible && displayedId === tab.id}
              controls={controls}
              activeTarget={activeTarget}
              setTabs={setTabs}
              close={(item, pane) =>
                item.development ? hideService(item) : close(item, pane)
              }
              split={split}
              canSplit={canSplit(tab)}
              toggleZoom={toggleZoom}
              paneProps={herdrSessions.paneProps}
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
        {herdrEnabled &&
          shown &&
          active &&
          (!activeHerdrTarget || coreActive) && (
            <LocalTerminalTools
              key={active.activePane}
              kind={
                coreActive
                  ? "core"
                  : inlineHerdrPanes.includes(active.activePane)
                    ? "inline-herdr"
                    : "local"
              }
              current={() => activeTarget.current}
              onNew={() => (coreActive ? void coreActions.run(active) : add())}
              onSplit={split}
              onClose={() =>
                active.development
                  ? hideService(active)
                  : close(active, active.activePane)
              }
              onSidebar={
                coreActive
                  ? async () => {
                      sidebarVisibility?.openSidebarPanel?.("herdr");
                    }
                  : herdr.toggleSidebar
              }
              onError={setBridgeError}
              onStop={
                coreActive
                  ? (control) =>
                      coreActions.stop(
                        control.herdrTarget ?? activeHerdrTarget,
                        () => {
                          if (activeTarget.current === control)
                            close(active, active.activePane);
                        },
                      )
                  : undefined
              }
              zoomed={zoomedPane === active.activePane}
              onZoom={() => toggleZoom(active.activePane)}
              canSplit={canSplit(active)}
              canAdd={count < TERMINAL_PANE_LIMIT}
              canZoom={active.panes.length > 1}
            />
          )}
        {herdrEnabled && shown && activeHerdrTarget && !coreActive && (
          <HerdrTerminalTools
            target={activeHerdrTarget}
            current={() => activeTarget.current}
            onError={setBridgeError}
            onOpen={(opened) =>
              navigate(worktreeUrl(opened.project_id, opened.path), {
                state: { preserveSidebar: true, herdrAttachment: opened },
              })
            }
          />
        )}
        {statusContainer
          ? visible && createPortal(statusBar, statusContainer)
          : statusBar}
      </div>
    </section>
  );
}
