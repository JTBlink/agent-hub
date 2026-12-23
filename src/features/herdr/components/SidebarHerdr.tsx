import { useEffect, useRef, useState } from "react";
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
import {
  HerdrSpaceDialog,
  type HerdrSpaceDialogRequest,
} from "./HerdrSpaceDialog";
import { HerdrSidebarLists } from "./HerdrSidebarLists";
import { HerdrSidebarStatus } from "./HerdrSidebarStatus";
import { useHerdrSidebarLists } from "../hooks/useHerdrSidebarLists";
import type { SidebarPanelRequest } from "../../../lib/sidebarSections";
import { remoteLocation } from "../remote/navigation";
import { useMachineSidebar } from "../remote/useMachineSidebar";
import { setCurrentHerdrSession } from "../lib/currentHerdrSession";
import { setHerdrSpaceColor } from "../hooks/useHerdrSpaceColors";
import { useHerdrSidebarSelection } from "../hooks/useHerdrSidebarSelection";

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
  const source = useHerdrSnapshot(active);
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
  const [spaceDialog, setSpaceDialog] =
    useState<HerdrSpaceDialogRequest | null>(null);
  const inFlight = useRef(false);
  const sessionSwitch = useRef(0);
  const panes = useHerdrPaneHistory(activeTerminal);
  const { mounted, latest, route, beginSelection, opening, setOpening } =
    useHerdrSidebarSelection(session);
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
      value.target.session === session ? snapshot : null,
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
    setOpened(value);
    panes.remember(value.target);
    navigate(worktreeUrl(value.project_id, value.path), {
      replace: navigation?.replace,
      state: {
        preserveSidebar: true,
        herdrAttachment: attachment,
        herdrSidebarSelection: true,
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
      const scope = latest.current;
      const created = await api.manageHerdrSpace(
        action,
        ...(session === DEFAULT_HERDR_SESSION ? [] : [session]),
      );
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
      if (created && scope === latest.current) await move(created);
    }, onError);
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
      const scope = latest.current;
      if (
        session === DEFAULT_HERDR_SESSION &&
        !inventory?.sessions.some(
          (item) => item.name === session && item.running,
        )
      )
        await api.prepareHerdrSession();
      if (scope !== latest.current) return;
      const value = await api.ensureHerdrWorkspace(session, project.id, path);
      if (scope === latest.current) await move(value);
    });
  };
  const selectSession = (name: string) => {
    const request = ++sessionSwitch.current;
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
    const stillSelected = () =>
      mounted.current &&
      sessionSwitch.current === request &&
      latest.current.route === route;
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
      setSpaceDialog({
        action: "create",
        project: workspace.project,
        path: selectedPath,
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
  const open = async (
    id: string,
    paneId?: string,
    onOpened?: (value: api.HerdrOpenedWorkspace) => void,
  ) => {
    if (inFlight.current) return false;
    const stillSelected = beginSelection();
    const pending = { id };
    setOpening(pending);
    setNotice("");
    try {
      const pane = snapshot?.panes.find(
        (item) => item.pane_id === paneId && item.workspace_id === id,
      );
      const value = await api.openHerdrWorkspace(session, id, pane?.pane_id);
      // The resolved target can attach immediately. Terminal sync fills in
      // any tabs or panes absent from the last sidebar snapshot.
      if (await move(value, { snapshotOnly: true, stillSelected }))
        onOpened?.(value);
      return true;
    } catch (cause) {
      if (stillSelected())
        setNotice(getErrorMessage(cause, t("herdr.workspaceUnavailable")));
      return false;
    } finally {
      setOpening((value) => (value === pending ? undefined : value));
      source.refresh();
    }
  };
  const openAgent = useHerdrAgentSelection({
    session,
    coreSession,
    snapshot,
    projects,
    move: (value) =>
      move(value, { snapshotOnly: true, stillSelected: beginSelection() }),
    open,
    onSeen: source.refresh,
    onError: (cause) => toast.error(getErrorMessage(cause, t("common.error"))),
  });
  const openSpace = (id: string) => {
    void open(id, panes.forSpace(session, id, snapshot));
  };
  const onManageSpace = coreSession
    ? (action: "rename" | "close", space: api.HerdrWorkspace) =>
        setSpaceDialog({
          action,
          workspaceId: space.workspace_id,
          label: space.label,
        })
    : undefined;
  const spaceDialogView = spaceDialog && (
    <HerdrSpaceDialog
      request={spaceDialog}
      disabled={busy || !coreSession || !inventory?.installed}
      onClose={() => setSpaceDialog(null)}
      submit={manageSpace}
    />
  );
  const machineSidebar = useMachineSidebar(
    active,
    remote,
    source,
    {
      spaces,
      disabled: busy,
      session,
      onOpen: openSpace,
      onManageSpace,
      onCreate: compact ? createSpace : undefined,
    },
    {
      view,
      viewTabs,
      // A workspace filter names a local workspace, so it leaves no remote agent.
      include: (agent) =>
        !filterId && (!pendingOnly || agentNeedsAttention(agent)),
      list: {
        agents,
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
  );
  if (machineSidebar.content)
    return (
      <>
        {machineSidebar.content}
        {spaceDialogView}
      </>
    );
  return (
    <>
      {settingsOpen && (
        <HerdrSettingsPanel
          key={panelRequest?.id}
          onBack={() => setSettingsOpen(false)}
          follow={follow}
          onCoreUpdated={source.refresh}
        />
      )}
      <div
        hidden={settingsOpen}
        className={cn("flex h-full min-h-0 flex-col", settingsOpen && "hidden")}
        aria-label="Herdr"
      >
        <HerdrSidebarToolbar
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
            standaloneCount: compact ? standaloneCount : 0,
            showStandalone,
            toggleStandalone: () => setShowStandalone((value) => !value),
          })}
        />
        {source.canSyncLegacy && syncError && (
          <p role="alert" className="shrink-0 px-3 pb-2 text-xs text-danger">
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
          unavailable={
            unavailable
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
            view={view}
            compact={!!compact}
            ready={!!snapshot}
            onCreate={compact ? createSpace : undefined}
            disableCreate={
              busy || !workspace.project || unavailable || projectFiles.loading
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
              onOpenWorktree: (projectId, path, parentWorkspaceId) =>
                void transact(async () => {
                  const stillSelected = beginSelection();
                  const value = await api.ensureHerdrWorkspace(
                    session,
                    projectId,
                    path,
                    parentWorkspaceId,
                  );
                  await move(value, { stillSelected });
                }),
              spaces,
              allSpaces: allSpaces,
              selected: opening?.id ?? current?.target.workspace_id,
              disabled: busy,
              reorderDisabled: !workspaceOrder.ready || workspaceOrder.saving,
              onReorder: reorder,
              onManageSpace,
              onOpen: openSpace,
            }}
            agents={machineSidebar.agents.list}
          />
        )}
        {machineSidebar.footer}
        {spaceDialogView}
      </div>
    </>
  );
}
