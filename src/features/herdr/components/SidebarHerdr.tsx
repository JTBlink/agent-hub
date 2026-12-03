import { useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useApp } from "../../../context/AppContext";
import { useHerdrSnapshot } from "../hooks/useHerdrSnapshot";
import { useHerdrSidebarProject } from "../hooks/useHerdrSidebarProject";
import { useHerdrFollowProject } from "../hooks/useHerdrFollowProject";
import { useHerdrProjectWorkspace } from "../hooks/useHerdrProjectWorkspace";
import { HerdrSettingsPanel } from "./HerdrSettingsPanel";
import { useHerdrWorkspaceOrder } from "../hooks/useHerdrWorkspaceOrder";
import { herdrWorkspaceAttachment } from "../lib/herdrWorkspaceTabs";
import {
  herdrDirectoryKey as normalized,
  herdrWorkspaceVisibility,
  isHerdrAppSpace,
  orderHerdrWorkspaces,
} from "../lib/herdrWorkspaces";
import { WorkspaceUnavailable } from "../../../components/worktree/WorkspaceUnavailable";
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
import { navigateHerdrList } from "./herdrListNavigation";
import { HerdrSidebarToolbar } from "./HerdrSidebarToolbar";
import { herdrWorkspaceActions } from "./herdrWorkspaceActions";
import { HerdrInstallPanel } from "./HerdrInstallPanel";
import {
  HerdrSpaceDialog,
  type HerdrSpaceDialogRequest,
} from "./HerdrSpaceDialog";
import { HerdrListResizeHandle } from "./HerdrListResizeHandle";
import {
  HerdrWorkspaceHeading,
  HerdrWorkspaceList,
} from "./HerdrWorkspaceList";
import { HerdrAgentList } from "./HerdrAgentList";
import { HerdrAgentDialog, type HerdrDialogRequest } from "./HerdrAgentDialog";
import type { SidebarPanelRequest } from "../../../lib/sidebarSections";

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
  const { projects, refreshProjects } = useApp();
  const { workspace, projectFiles, selectedPath, unavailable } =
    useHerdrSidebarProject(projects, active);
  const source = useHerdrSnapshot(active);
  const { session, snapshot, inventory, coreSession } = source;
  const workspaceOrder = useHerdrWorkspaceOrder(
    session,
    snapshot?.workspaces ?? [],
  );
  const orderedWorkspaces = orderHerdrWorkspaces(
    snapshot?.workspaces ?? [],
    workspaceOrder.order,
  );
  const [workspaceFilter, setWorkspaceFilter] = useState({
    session: "",
    id: "",
  });
  const [pendingOnly, setPendingOnly] = useState(false);
  const [showStandalone, setShowStandalone] = useState(false);
  const [agentsOpen, setAgentsOpen] = useState(true);
  const [grouped, setGrouped] = useState(true);
  const [share, setShare] = useState(47);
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
  const [dialog, setDialog] = useState<HerdrDialogRequest | null>(null);
  const [spaceDialog, setSpaceDialog] =
    useState<HerdrSpaceDialogRequest | null>(null);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const inFlight = useRef(false);
  const sessionSwitch = useRef(0);
  const lastPanes = useRef(new Map<string, string>());
  const checkoutUrl = location.pathname + location.search;
  const latest = useRef({ session, route: location.key, checkoutUrl });
  useLayoutEffect(() => {
    latest.current = { session, route: location.key, checkoutUrl };
  }, [session, location.key, checkoutUrl]);
  const current =
    opened?.target.session === session &&
    (!workspace.project ||
      (opened.project_id === workspace.project.id &&
        normalized(opened.path) ===
          normalized(workspace.path ?? workspace.project.path)))
      ? opened
      : null;
  const pane = snapshot?.panes.find(
    (p) => p.pane_id === current?.target.pane_id,
  );
  const compact = coreSession && inventory?.installed;
  const hideStandalone = compact && !showStandalone;
  const { rows: workspaceRows, standaloneCount } = herdrWorkspaceVisibility(
    orderedWorkspaces,
    !!hideStandalone,
  );
  const filterId =
    workspaceFilter.session === session &&
    workspaceRows.some((w) => w.workspace_id === workspaceFilter.id)
      ? workspaceFilter.id
      : "";
  const spaces = workspaceRows.filter(
    (w) => !filterId || w.workspace_id === filterId,
  );
  const agents =
    snapshot?.agents.filter(
      (a) =>
        (!pendingOnly || a.agent_status === "blocked") &&
        (!hideStandalone ||
          a.desktop_owned ||
          isHerdrAppSpace(a.workspace_id)) &&
        (!filterId || a.workspace_id === filterId),
    ) ?? [];
  const setFilter = (id: string) => setWorkspaceFilter({ session, id });
  const togglePending = () => {
    setPendingOnly((value) => !value);
    setAgentsOpen(true);
  };
  const move = async (
    value: api.HerdrOpenedWorkspace,
    navigation?: { replace?: boolean; stillSelected?: () => boolean },
  ) => {
    const scope = latest.current;
    if (!mounted.current) return;
    // Existing projects can route immediately. A newly registered project only
    // needs its metadata in the shared context before the route resolves.
    const known = projects.some((project) => project.id === value.project_id);
    const project = known
      ? undefined
      : (await getProjectMetadata()).find(
          (item) => item.id === value.project_id,
        );
    if (
      !mounted.current ||
      navigation?.stillSelected?.() === false ||
      scope.session !== latest.current.session ||
      scope.route !== latest.current.route
    )
      return;
    if (!known && !project) throw new Error("Herdr project is unavailable");
    if (project) void refreshProjects(project);
    let attachment = herdrWorkspaceAttachment(snapshot, value);
    if (
      !navigation?.stillSelected &&
      !attachment.tab_id &&
      isHerdrAppSpace(value.target.workspace_id)
    ) {
      const fresh = await api
        .getHerdrSnapshot(value.target.session)
        .catch(() => null);
      if (!mounted.current || scope !== latest.current) return;
      attachment = herdrWorkspaceAttachment(fresh, value);
    }
    setOpened(value);
    lastPanes.current.set(
      `${session}:${value.target.workspace_id}`,
      value.target.pane_id,
    );
    navigate(worktreeUrl(value.project_id, value.path), {
      replace: navigation?.replace,
      state: {
        preserveSidebar: true,
        herdrAttachment: attachment,
      },
    });
    if (project) void refreshProjects();
  };
  useHerdrProjectWorkspace({
    enabled:
      follow.enabled &&
      active &&
      !unavailable &&
      !projectFiles.loading &&
      projectFiles.worktrees.length > 0 &&
      !!inventory?.installed &&
      session === DEFAULT_HERDR_SESSION,
    session,
    projectId: workspace.project?.id,
    path: workspace.path,
    onReady: (value) => move(value, { replace: true }),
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
        if (!coreSession && report.sessions > 0 && scope === latest.current)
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
        lastPanes.current.delete(`${session}:${action.workspace_id}`);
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
      projectFiles.loading ||
      !selected?.backend ||
      !previous?.backend ||
      selected.backend === previous.backend ||
      (!selected.running && selected.backend !== "core")
    )
      return;
    const stillSelected = () =>
      mounted.current &&
      sessionSwitch.current === request &&
      latest.current.checkoutUrl === checkoutUrl;
    void api
      .ensureHerdrWorkspace(name, project.id, path)
      .then((value) => {
        if (stillSelected()) return move(value, { stillSelected });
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
  const open = (id: string, paneId?: string) =>
    transact(
      async () => {
        const scope = latest.current;
        const value = await api.openHerdrWorkspace(
          session,
          id,
          paneId &&
            snapshot?.panes.some(
              (p) => p.pane_id === paneId && p.workspace_id === id,
            )
            ? paneId
            : undefined,
        );
        if (
          scope.session === latest.current.session &&
          scope.route === latest.current.route
        )
          await move(value);
      },
      (cause) =>
        setNotice(getErrorMessage(cause, t("herdr.workspaceUnavailable"))),
    );
  const openSpace = (id: string) => {
    const last = lastPanes.current.get(`${session}:${id}`);
    const directory = snapshot?.workspaces.find(
      (space) => space.workspace_id === id,
    )?.directory;
    const matchesDirectory = snapshot?.panes.some(
      (pane) =>
        pane.pane_id === last && normalized(pane.cwd) === normalized(directory),
    );
    void open(
      id,
      !isHerdrAppSpace(id) || !directory || matchesDirectory ? last : undefined,
    );
  };
  const focus = async (target: api.HerdrTarget) => {
    const scope = latest.current;
    const value = await api.openHerdrWorkspace(
      target.session,
      target.workspace_id,
      target.pane_id,
    );
    if (
      scope.session === latest.current.session &&
      scope.route === latest.current.route
    )
      await move(value);
  };
  const request = (mode: HerdrDialogRequest["mode"], agent: api.HerdrPane) => {
    const target = api.herdrTarget(session, agent);
    const label = `${snapshot?.workspaces.find((w) => w.workspace_id === agent.workspace_id)?.label ?? agent.workspace_id} / ${snapshot?.tabs.find((t) => t.tab_id === agent.tab_id)?.label ?? agent.tab_id} / ${agent.name ?? agent.agent ?? agent.pane_id}`;
    if (mode === "output")
      void transact(async () => {
        const scope = latest.current;
        const result = await api.runHerdrAction(target, "read");
        if (
          mounted.current &&
          scope.route === latest.current.route &&
          latest.current.session === session
        )
          setDialog({ mode, target, label, output: result.output ?? "" });
      });
    else setDialog({ mode, target, label });
  };
  return (
    <>
      {settingsOpen && (
        <HerdrSettingsPanel
          key={panelRequest?.id}
          onBack={() => setSettingsOpen(false)}
          follow={follow}
        />
      )}
      <div
        hidden={settingsOpen}
        className={cn("flex h-full min-h-0 flex-col", settingsOpen && "hidden")}
        aria-label="Herdr"
      >
        <HerdrSidebarToolbar
          source={source}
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
            newAgent:
              pane && !unavailable ? () => request("new", pane) : undefined,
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
        {(!inventory || (!snapshot && source.loading)) && !source.error && (
          <p role="status" className="p-3 text-xs text-muted">
            {t("common.loading")}
          </p>
        )}
        {unavailable ? (
          <WorkspaceUnavailable
            compact
            path={selectedPath ?? ""}
            loading={projectFiles.loading}
            missing={!projectFiles.error}
            onRetry={() => {
              void projectFiles.refresh();
              source.refresh();
            }}
          />
        ) : (
          (notice || source.error) && (
            <div
              role="status"
              className="shrink-0 px-3 py-2 text-xs text-muted"
            >
              {notice || t("herdr.sessionUnavailable")}
              <button
                className="app-button-ghost ml-1"
                onClick={source.refresh}
              >
                {t("common.retry")}
              </button>
            </div>
          )
        )}
        {inventory?.installed && !inventory.sessions.some((s) => s.running) && (
          <p className="p-3 text-xs text-muted">
            {t("herdr.noRunningSessions")}
          </p>
        )}
        {inventory?.installed && (
          <HerdrWorkspaceHeading
            spaces={spaces}
            onCreate={compact ? createSpace : undefined}
            disableCreate={
              busy || !workspace.project || unavailable || projectFiles.loading
            }
          />
        )}
        {snapshot && (
          <>
            <div className="flex min-h-0 flex-1 flex-col">
              <section
                className="flex min-h-0 flex-col"
                style={{
                  flexBasis: agentsOpen ? `${share}%` : undefined,
                  flexGrow: agentsOpen ? 0 : 1,
                }}
                aria-label={t("herdr.workspaces")}
              >
                <div
                  className="min-h-0 flex-1 overflow-y-auto px-1 pb-1"
                  onKeyDown={navigateHerdrList}
                >
                  <HerdrWorkspaceList
                    session={session}
                    onWorktreeDeleted={(projectId, path) => {
                      if (
                        workspace.project?.id === projectId &&
                        normalized(workspace.path) === normalized(path)
                      )
                        navigate(worktreeUrl(projectId), {
                          state: { preserveSidebar: true },
                        });
                      source.refresh();
                    }}
                    projects={active ? projects : []}
                    onOpenWorktree={(projectId, path, parentWorkspaceId) =>
                      void transact(async () => {
                        const scope = latest.current;
                        const value = await api.ensureHerdrWorkspace(
                          session,
                          projectId,
                          path,
                          parentWorkspaceId,
                        );
                        if (
                          scope.session === latest.current.session &&
                          scope.route === latest.current.route
                        ) {
                          await move(value);
                          source.refresh();
                        }
                      })
                    }
                    spaces={spaces}
                    allSpaces={snapshot.workspaces}
                    selected={current?.target.workspace_id}
                    disabled={busy}
                    reorderDisabled={
                      !workspaceOrder.ready || workspaceOrder.saving
                    }
                    onReorder={reorder}
                    onManageSpace={
                      coreSession
                        ? (action, space) =>
                            setSpaceDialog({
                              action,
                              workspaceId: space.workspace_id,
                              label: space.label,
                            })
                        : undefined
                    }
                    onOpen={openSpace}
                  />
                  {!spaces.length && (
                    <p className="px-3 py-2 text-xs text-muted">
                      {t(
                        compact
                          ? "herdr.noCoreWorkspaces"
                          : "herdr.noWorkspaces",
                      )}
                    </p>
                  )}
                </div>
              </section>
              {agentsOpen && (
                <HerdrListResizeHandle value={share} onChange={setShare} />
              )}
              <HerdrAgentList
                agents={agents}
                workspaces={snapshot.workspaces}
                tabs={snapshot.tabs}
                selectedPaneId={current?.target.pane_id}
                agentsOpen={agentsOpen}
                grouped={grouped}
                busy={busy}
                onToggle={() => setAgentsOpen((value) => !value)}
                onToggleGrouping={() => setGrouped((value) => !value)}
                open={(id, paneId) => void open(id, paneId)}
                request={request}
              />
            </div>
          </>
        )}
        {spaceDialog && (
          <HerdrSpaceDialog
            request={spaceDialog}
            disabled={busy || !coreSession || !inventory?.installed}
            onClose={() => setSpaceDialog(null)}
            submit={manageSpace}
          />
        )}
        {dialog && (
          <HerdrAgentDialog
            key={`${dialog.mode}:${dialog.target.session}:${dialog.target.pane_id}`}
            request={dialog}
            onClose={() => setDialog(null)}
            onComplete={source.refresh}
            onFocus={focus}
          />
        )}
      </div>
    </>
  );
}
