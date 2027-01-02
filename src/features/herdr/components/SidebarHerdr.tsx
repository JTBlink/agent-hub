import {
  SidebarVisibilityContext,
  WorkspaceDirectoryContext,
} from "../../../hooks/sidebarVisibility";
import { useContext, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useApp } from "../../../context/AppContext";
import { useHerdrPaneHistory } from "../hooks/useHerdrPaneHistory";
import { useHerdrSnapshot } from "../hooks/useHerdrSnapshot";
import { useActiveHerdrTerminal } from "../../../lib/activeHerdrTerminal";
import { isHerdrCoreTarget } from "../../../integrations/herdr/contracts";
import { herdrFocusedPane } from "../lib/herdrFocusedPane";
import { agentNeedsAttention } from "../lib/herdrAgentPresentation";
import { useHerdrAgentSelection } from "../hooks/useHerdrAgentSelection";
import { useHerdrSidebarProject } from "../hooks/useHerdrSidebarProject";
import { useHerdrFollowProject } from "../hooks/useHerdrFollowProject";
import { useHerdrProjectWorkspace } from "../hooks/useHerdrProjectWorkspace";
import { HerdrSettingsPanel } from "./HerdrSettingsPanel";
import {
  herdrWorkspaceAttachment,
  sessionWorkspace,
} from "../lib/herdrWorkspaceTabs";
import {
  herdrDirectoryKey as normalized,
  isHerdrAppSpace,
} from "../lib/herdrWorkspaces";
import * as api from "../api";
import { DEFAULT_HERDR_SESSION } from "../lib/herdrControlApi";
import {
  lastHerdrAttachment,
  readTerminalLayout,
} from "../../../lib/terminalLayout";
import { getProjectMetadata } from "../../../lib/tauri";
import { getErrorMessage } from "../../../lib/error";
import { worktreeUrl } from "../../../lib/worktreeApi";
import { cn } from "../../../utils";
import { HerdrSidebarToolbar } from "./HerdrSidebarToolbar";
import { herdrWorkspaceActions } from "./herdrWorkspaceActions";
import { HerdrInstallPanel } from "./HerdrInstallPanel";
import { useHerdrSpaceDialog } from "../hooks/useHerdrSpaceDialog";
import { HerdrSidebarLists } from "./HerdrSidebarLists";
import { HerdrSidebarStatus } from "./HerdrSidebarStatus";
import { useHerdrSidebarLists } from "../hooks/useHerdrSidebarLists";
import type { SidebarPanelRequest } from "../../../lib/sidebarSections";
import { remoteLocation } from "../remote/navigation";
import { useMachineSidebar } from "../remote/useMachineSidebar";
import { setCurrentHerdrSession } from "../lib/currentHerdrSession";
import { setHerdrSpaceColor } from "../hooks/useHerdrSpaceColors";
import {
  herdrSidebarSelectionState,
  useHerdrSidebarSelection,
} from "../hooks/useHerdrSidebarSelection";
import { workspaceDirectories } from "../lib/herdrProjectGroups";
import { openHerdrSpace } from "../lib/openHerdrSpace";
import { openHerdrWorktree } from "../lib/openHerdrWorktree";

export function SidebarHerdr({
  active,
  request: panelRequest,
}: {
  active: boolean;
  request?: SidebarPanelRequest;
}) {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const remote = remoteLocation(location.pathname, location.search);
  const { projects, refreshProjects } = useApp();
  const { workspace, projectFiles, selectedPath, unavailable } =
    useHerdrSidebarProject(projects, active);
  const directory = useContext(WorkspaceDirectoryContext);
  const sidebar = useContext(SidebarVisibilityContext);
  const source = useHerdrSnapshot(active, remote?.session);
  const { session, snapshot, inventory, coreSession } = source;
  // Remote machines and unconfirmed sessions have no local project membership.
  const localSession =
    !remote && inventory?.sessions.some((item) => item.name === session)
      ? session
      : undefined;
  useEffect(() => {
    setCurrentHerdrSession(localSession);
    return () => setCurrentHerdrSession(undefined);
  }, [localSession]);
  const activeTerminal = useActiveHerdrTerminal();
  const selectedAgent =
    activeTerminal?.session === session
      ? isHerdrCoreTarget(activeTerminal)
        ? activeTerminal
        : snapshot
          ? herdrFocusedPane(snapshot, activeTerminal)
          : undefined
      : undefined;
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [syncError, setSyncError] = useState("");
  const [settings, setSettings] = useState({
    requestId: panelRequest?.id,
    open: panelRequest?.view === "settings",
  });
  if (settings.requestId !== panelRequest?.id) {
    setSettings({
      requestId: panelRequest?.id,
      open: panelRequest?.view === "settings",
    });
  }
  const settingsOpen = settings.open;
  const setSettingsOpen = (open: boolean) =>
    setSettings({ requestId: panelRequest?.id, open });
  const follow = useHerdrFollowProject();
  const [opened, setOpened] = useState<api.HerdrOpenedWorkspace | null>(() =>
    lastHerdrAttachment(readTerminalLayout()),
  );
  const inFlight = useRef(false);
  const panes = useHerdrPaneHistory();
  const selection = useHerdrSidebarSelection(session, location);
  const { mounted, latest } = selection;
  const current =
    opened?.target.session === session &&
    (!workspace.project ||
      (opened.project_id === workspace.project.id &&
        normalized(opened.path) ===
          normalized(workspace.path ?? workspace.project.path)))
      ? opened
      : null;
  const compact = coreSession && inventory?.installed;
  const {
    allSpaces,
    workspaceOrder,
    workspaceRows,
    standaloneCount,
    filterId,
    spaces,
    agents,
    totalAgents,
    view,
    viewTabs,
    setFilter,
    togglePending,
    pendingOnly,
    showStandalone,
    setShowStandalone,
    grouped,
    setGrouped,
  } = useHerdrSidebarLists(session, snapshot, !!compact, coreSession);
  const move = async (
    value: api.HerdrOpenedWorkspace,
    navigation?: {
      replace?: boolean;
      stillSelected?: () => boolean;
      snapshotOnly?: boolean;
      restoreSession?: boolean;
    },
  ) => {
    const scope = latest.current;
    const isCurrent = () =>
      mounted.current &&
      (navigation?.stillSelected?.() ?? scope === latest.current);
    if (!isCurrent()) return;
    // Existing projects can route immediately. A newly registered project only
    // needs its metadata in the shared context before the route resolves.
    const known = projects.some((project) => project.id === value.project_id);
    const project = known
      ? undefined
      : (await getProjectMetadata()).find(
          (item) => item.id === value.project_id,
        );
    if (!isCurrent()) return;
    if (!known && !project) throw new Error("Herdr project is unavailable");
    if (project) void refreshProjects(project);
    let attachment = herdrWorkspaceAttachment(
      navigation?.restoreSession || value.target.session !== session
        ? null
        : snapshot,
      value,
    );
    if (
      !navigation?.snapshotOnly &&
      !attachment.tab_id &&
      isHerdrAppSpace(value.target.workspace_id)
    ) {
      const fresh = await api
        .getHerdrSnapshot(value.target.session)
        .catch(() => null);
      if (!isCurrent()) return;
      if (navigation?.restoreSession && fresh)
        value = sessionWorkspace(
          fresh,
          value,
          panes.last(value.target.session, value.target.workspace_id),
        );
      attachment = herdrWorkspaceAttachment(fresh, value);
    }
    setNotice("");
    if (value.target.session !== session)
      source.setSession(value.target.session);
    setOpened(value);
    panes.remember(value.target);
    navigate(worktreeUrl(value.project_id, value.path), {
      replace: navigation?.replace,
      state: {
        preserveSidebar: true,
        herdrAttachment: attachment,
        ...herdrSidebarSelectionState,
      },
    });
    if (project) void refreshProjects();
    return true;
  };
  useHerdrProjectWorkspace({
    enabled:
      follow.enabled &&
      active &&
      !remote &&
      !unavailable &&
      !projectFiles.loading &&
      projectFiles.worktrees.length > 0 &&
      !!inventory?.installed &&
      session === DEFAULT_HERDR_SESSION,
    session,
    projectId: workspace.project?.id,
    path: workspace.path,
    onReady: async (value) => {
      await move(value, { replace: true });
    },
    onError: () => setNotice(t("herdr.workspaceUnavailable")),
    refresh: source.refresh,
  });
  const transact = async (
    job: () => Promise<void>,
    onError: (error: unknown) => void = () =>
      setNotice(t("herdr.workspaceUnavailable")),
  ) => {
    if (inFlight.current) return false;
    const scope = latest.current;
    inFlight.current = true;
    setBusy(true);
    setNotice("");
    try {
      await job();
      return true;
    } catch (error) {
      if (
        scope.session === latest.current.session &&
        scope.route === latest.current.route
      )
        onError(error);
      return false;
    } finally {
      inFlight.current = false;
      setBusy(false);
      source.refresh();
    }
  };
  const syncLegacy = () =>
    void transact(
      async () => {
        setSyncError("");
        const scope = latest.current;
        const report = await api.syncLegacyHerdrWorkspaces(
          ...(coreSession && session !== DEFAULT_HERDR_SESSION
            ? [session]
            : []),
        );
        if (scope !== latest.current) return;
        if (report.pending_tabs)
          toast.warning(
            t("herdr.importLegacyPending", { count: report.pending_tabs }),
          );
        else
          toast.success(
            t("herdr.importLegacyDone", { count: report.restored_spaces }),
          );
        if (!coreSession && report.sessions > 0)
          source.setSession(DEFAULT_HERDR_SESSION);
      },
      (cause) =>
        setSyncError(getErrorMessage(cause, t("herdr.syncLegacyFailed"))),
    );
  const manageSpace = (
    action: api.HerdrSpaceAction,
    onError: (cause: unknown) => void = (cause) =>
      toast.error(getErrorMessage(cause, t("common.error"))),
  ) =>
    transact(async () => {
      const stillSelected =
        action.action === "create" ? selection.begin() : undefined;
      const created = await api.manageHerdrSpace(
        action,
        ...(session === DEFAULT_HERDR_SESSION ? [] : [session]),
      );
      if (action.action === "organize") {
        for (const [, ...removed] of action.groups)
          for (const id of removed) panes.forget(session, id);
      }
      if (action.action === "close") {
        panes.forget(session, action.workspace_id);
        void setHerdrSpaceColor(session, action.workspace_id).catch(() => {});
        setOpened((value) =>
          value?.target.session === session &&
          value.target.workspace_id === action.workspace_id
            ? null
            : value,
        );
      }
      if (created && stillSelected?.()) await move(created, { stillSelected });
    }, onError);
  const spaceDialog = useHerdrSpaceDialog(snapshot, {
    disabled: busy || !coreSession || !inventory?.installed,
    submit: manageSpace,
  });
  const reorder = (from: string, to: string) => {
    const shared = isHerdrAppSpace(from);
    if (shared !== isHerdrAppSpace(to)) return;
    if (shared && coreSession)
      void manageSpace({
        action: "move",
        workspace_id: from,
        over_workspace_id: to,
      });
    if (!shared)
      void workspaceOrder
        .move(from, to)
        .catch(() => toast.error(t("herdr.workspaceOrderSaveFailed")));
  };
  const openCurrent = () => {
    const { project, path } = workspace;
    if (!project) return;
    void transact(async () => {
      const stillSelected = selection.begin();
      if (
        session === DEFAULT_HERDR_SESSION &&
        !inventory?.sessions.some(
          (item) => item.name === session && item.running,
        )
      )
        await api.prepareHerdrSession();
      if (!stillSelected()) return;
      const value = await api.ensureHerdrWorkspace(session, project.id, path);
      await move(value, { stillSelected });
    });
  };
  const selectSession = (name: string) => {
    const stillSelected = selection.begin(undefined, name);
    source.setSession(name);
    setNotice("");
    const { project, path } = workspace;
    const selected = inventory?.sessions.find((item) => item.name === name);
    const previous = inventory?.sessions.find((item) => item.name === session);
    if (
      !project ||
      unavailable ||
      !selected?.backend ||
      !previous?.backend ||
      name === session ||
      (!selected.running && selected.backend !== "core")
    )
      return;
    // The backend validates the checkout even during a background worktree refresh.
    void api
      .ensureHerdrWorkspace(name, project.id, path)
      .then((value) => {
        if (stillSelected())
          return move(value, { stillSelected, restoreSession: true });
      })
      .catch((cause) => {
        if (stillSelected())
          setNotice(getErrorMessage(cause, t("herdr.workspaceUnavailable")));
      });
  };
  const createSpace = () => {
    if (workspace.project)
      void manageSpace({
        action: "create",
        project_id: workspace.project.id,
        path: selectedPath,
        name: "",
      });
  };
  const refreshWorktrees = () =>
    void transact(async () => {
      if (
        inventory?.sessions.some(
          (item) => item.name === session && item.running,
        )
      )
        await api.refreshHerdrWorktrees(session);
    });
  const select = async (
    id: string,
    load: (stillSelected: () => boolean) => Promise<api.HerdrOpenedWorkspace>,
    navigation?: { snapshotOnly: boolean },
  ) => {
    if (inFlight.current) return false;
    const stillSelected = selection.begin(id);
    setNotice("");
    try {
      const value = await load(stillSelected);
      await move(value, { ...navigation, stillSelected });
      return true;
    } catch (cause) {
      if (stillSelected())
        setNotice(getErrorMessage(cause, t("herdr.workspaceUnavailable")));
      return false;
    } finally {
      if (stillSelected()) selection.clearOpening();
      source.refresh();
    }
  };
  // The resolved target can attach immediately. Terminal sync fills in any
  // tabs or panes absent from the last sidebar snapshot.
  const open = (id: string, paneId?: string) => {
    const pane = snapshot?.panes.find(
      (item) => item.pane_id === paneId && item.workspace_id === id,
    );
    return select(
      id,
      () => api.openHerdrWorkspace(session, id, pane?.pane_id),
      { snapshotOnly: true },
    );
  };
  const openWorktree = (projectId: string, path: string, parentId: string) =>
    void select(`worktree:${path}`, () =>
      openHerdrWorktree(session, projectId, path, parentId),
    );
  const openAgent = useHerdrAgentSelection({
    session,
    coreSession,
    snapshot,
    projects,
    move: (value) =>
      move(value, { snapshotOnly: true, stillSelected: selection.begin() }),
    open,
    onError: (cause) => toast.error(getErrorMessage(cause, t("common.error"))),
  });
  const openSpace = (id: string) => {
    const remembered = panes.forSpace(session, id, snapshot);
    void select(
      id,
      (stillSelected) => openHerdrSpace(session, id, remembered, stillSelected),
      { snapshotOnly: true },
    );
  };
  const toggleStandalone = () => setShowStandalone((value) => !value);
  const onManageSpace = coreSession ? spaceDialog.manage : undefined;
  const machineSidebar = useMachineSidebar(
    active,
    remote,
    source,
    {
      spaces,
      allSpaces,
      projects: active ? projects : [],
      disabled: busy,
      session,
      onOpen: openSpace,
      onRemoteSelect: selection.cancel,
      onManageSpace,
      onCreate: compact ? createSpace : undefined,
    },
    {
      view,
      viewTabs,
      showStandalone,
      include: (agent) => !pendingOnly || agentNeedsAttention(agent),
      list: {
        agents,
        session,
        total: totalAgents,
        workspaces: allSpaces,
        tabs: snapshot?.tabs,
        selectedAgent,
        grouped,
        busy,
        onToggleGrouping: () => setGrouped((value) => !value),
        open: openAgent,
        setPinned: coreSession
          ? async (pane, pinned) => {
              try {
                await api.runHerdrAction(
                  api.herdrTarget(session, pane),
                  pinned ? "pin" : "unpin",
                );
              } finally {
                source.refresh();
              }
            }
          : undefined,
      },
    },
    { hasLocal: !!compact && standaloneCount > 0, onToggle: toggleStandalone },
  );
  const handledEntry = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (
      !active ||
      remote ||
      !location.state?.openFirstSpace ||
      handledEntry.current === location.key ||
      !snapshot ||
      !workspaceOrder.ready ||
      projectFiles.loading ||
      busy ||
      selection.opening
    )
      return;
    if (workspace.project && !unavailable) {
      if (projectFiles.worktrees.length) handledEntry.current = location.key;
      return;
    }
    const first = machineSidebar.localGroup?.folded
      ? undefined
      : spaces.find(
          (space) =>
            space.directory &&
            (!unavailable ||
              normalized(space.directory) !== normalized(selectedPath)),
        );
    if (!first && !machineSidebar.firstRemote) return;
    handledEntry.current = location.key;
    if (first) openSpace(first.workspace_id);
    else machineSidebar.firstRemote?.();
  });
  if (!directory && machineSidebar.content)
    return (
      <>
        {machineSidebar.content}
        {spaceDialog.view}
      </>
    );
  return (
    <>
      {!directory && settingsOpen && (
        <HerdrSettingsPanel
          key={panelRequest?.id}
          onBack={() => setSettingsOpen(false)}
          follow={follow}
          onCoreUpdated={source.refresh}
        />
      )}
      <div
        hidden={!directory && settingsOpen}
        className={cn(
          "flex h-full min-h-0 flex-col",
          !directory && settingsOpen && "hidden",
        )}
        aria-label="Herdr"
      >
        <HerdrSidebarToolbar
          summaries={machineSidebar.summaries}
          source={source}
          viewTabs={machineSidebar.agents.viewTabs}
          busy={busy}
          canOpen={!!workspace.project && !unavailable && !projectFiles.loading}
          onOpen={openCurrent}
          onSelectSession={selectSession}
          onRefresh={refreshWorktrees}
          onSettings={() => setSettingsOpen(true)}
          onSyncLegacy={source.canSyncLegacy ? syncLegacy : undefined}
          workspaceActions={herdrWorkspaceActions({
            t,
            workspaceRows,
            filterId,
            setFilter,
            pendingOnly,
            togglePending,
            hasStandalone: machineSidebar.hasStandalone,
            showStandalone,
            toggleStandalone,
          })}
        />
        {directory || (
          <>
            {(sidebar?.workspaceChatActive || view === "workspaces") &&
              active &&
              sidebar?.workspaceChats}
            {source.canSyncLegacy && syncError && (
              <p
                role="alert"
                className="shrink-0 px-3 pb-2 text-xs text-danger"
              >
                {syncError}
              </p>
            )}
            {inventory && source.coreMissing && (
              <HerdrInstallPanel
                core={inventory.core}
                disabled={busy}
                transact={transact}
              />
            )}
            <HerdrSidebarStatus
              source={source}
              notice={notice}
              recovery={machineSidebar.recovery}
              unavailable={
                unavailable && location.pathname.startsWith("/project/")
                  ? {
                      path: selectedPath ?? "",
                      loading: projectFiles.loading,
                      missing: !projectFiles.error,
                      onRetry: () => {
                        void projectFiles.refresh();
                        source.refresh();
                      },
                    }
                  : undefined
              }
            />
            {inventory?.installed && (
              <HerdrSidebarLists
                id={viewTabs.id}
                view={sidebar?.workspaceChatActive ? "workspaces" : view}
                compact={!!compact}
                ready={!!snapshot}
                onCreate={compact ? createSpace : undefined}
                disableCreate={
                  busy ||
                  !workspace.project ||
                  unavailable ||
                  projectFiles.loading
                }
                onOpenProject={(id, path) =>
                  void select(id, () =>
                    api.ensureHerdrWorkspace(session, id, path),
                  )
                }
                onOrganize={
                  coreSession
                    ? (groups) => manageSpace({ action: "organize", groups })
                    : undefined
                }
                activeSpace={
                  activeTerminal?.session === session
                    ? activeTerminal.workspace_id
                    : current?.target.workspace_id
                }
                workspaceGroups={machineSidebar.groups}
                localGroup={machineSidebar.localGroup}
                workspaces={{
                  session,
                  onWorktreeDeleted: (projectId, path) => {
                    if (
                      workspace.project?.id === projectId &&
                      normalized(workspace.path) === normalized(path)
                    )
                      navigate(worktreeUrl(projectId), {
                        state: { preserveSidebar: true },
                      });
                    source.refresh();
                  },
                  projects: active ? projects : [],
                  onOpenWorktree: openWorktree,
                  spaces,
                  allSpaces: allSpaces,
                  selected: selection.opening ?? current?.target.workspace_id,
                  disabled: busy,
                  reorderDisabled:
                    !workspaceOrder.ready || workspaceOrder.saving,
                  onReorder: reorder,
                  onManageSpace,
                  directories: workspaceDirectories(snapshot?.panes ?? []),
                  onOpen: (id, pane) =>
                    pane ? void open(id, pane) : openSpace(id),
                }}
                agents={machineSidebar.agents.list}
              />
            )}
            {machineSidebar.footer}
          </>
        )}
        {spaceDialog.view}
      </div>
    </>
  );
}
