import { useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useApp } from "../../../context/AppContext";
import { useActiveWorkspace } from "../../../hooks/useActiveWorkspace";
import { useHerdrSnapshot } from "../hooks/useHerdrSnapshot";
import { useHerdrFollowProject } from "../hooks/useHerdrFollowProject";
import { useHerdrProjectWorkspace } from "../hooks/useHerdrProjectWorkspace";
import { HerdrSettingsPanel } from "./HerdrSettingsPanel";
import { useHerdrWorkspaceOrder } from "../hooks/useHerdrWorkspaceOrder";
import {
  herdrWorkspaceVisibility,
  isHerdrAppSpace,
  orderHerdrWorkspaces,
} from "../lib/herdrWorkspaces";
import { useProjectWorktrees } from "../../../hooks/useProjectWorktrees";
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
import { HerdrLegacySidebarControls } from "./HerdrSidebarControls";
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

const normalized = (path?: string | null) =>
  path?.replace(/\\/g, "/").replace(/\/+$/, "");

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
  const workspace = useActiveWorkspace(projects);
  const projectFiles = useProjectWorktrees(
    active ? workspace.project?.id : undefined,
  );
  const selectedPath = workspace.path ?? workspace.project?.path;
  const unavailable =
    !!workspace.project &&
    (!!projectFiles.error ||
      (projectFiles.worktrees.length > 0 &&
        !projectFiles.worktrees.some(
          (tree) =>
            normalized(tree.path) === normalized(selectedPath) &&
            tree.available,
        )));
  const source = useHerdrSnapshot(active);
  const { session, snapshot, inventory } = source;
  const canSyncLegacy =
    inventory?.core && inventory.installed && inventory.legacy_tui;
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
  const [showStandalone, setShowStandalone] = useState(true);
  const [agentsOpen, setAgentsOpen] = useState(true);
  const [grouped, setGrouped] = useState(true);
  const [share, setShare] = useState(47);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [syncNotice, setSyncNotice] = useState({ message: "", error: false });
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
  const lastPanes = useRef(new Map<string, string>());
  const latest = useRef({ session, route: location.key });
  useLayoutEffect(() => {
    latest.current = { session, route: location.key };
  }, [session, location.key]);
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
  const compact = inventory?.core && inventory.installed;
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
    navigation?: { replace: boolean },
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
      scope.session !== latest.current.session ||
      scope.route !== latest.current.route
    )
      return;
    if (!known && !project) throw new Error("Herdr project is unavailable");
    if (project) void refreshProjects(project);
    setOpened(value);
    lastPanes.current.set(
      `${session}:${value.target.workspace_id}`,
      value.target.pane_id,
    );
    navigate(worktreeUrl(value.project_id, value.path), {
      ...navigation,
      state: { preserveSidebar: true, herdrAttachment: value },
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
        setSyncNotice({ message: "", error: false });
        const report = await api.syncLegacyHerdrWorkspaces();
        setSyncNotice({
          message: t("herdr.syncLegacySummary", report),
          error: false,
        });
      },
      (cause) =>
        setSyncNotice({
          message: getErrorMessage(cause, t("herdr.syncLegacyFailed")),
          error: true,
        }),
    );
  const manageSpace = (
    action: api.HerdrSpaceAction,
    onError: (cause: unknown) => void = (cause) =>
      toast.error(getErrorMessage(cause, t("common.error"))),
  ) =>
    transact(async () => {
      const scope = latest.current;
      const created = await api.manageHerdrSpace(action);
      if (action.action === "close") {
        lastPanes.current.delete(`${session}:${action.workspace_id}`);
        setOpened((value) =>
          value?.target.workspace_id === action.workspace_id ? null : value,
        );
      }
      if (created && scope === latest.current) await move(created);
    }, onError);
  const reorder = (from: string, to: string) => {
    const shared = isHerdrAppSpace(from);
    if (shared !== isHerdrAppSpace(to)) return;
    if (shared && inventory?.core)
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
      if (session === DEFAULT_HERDR_SESSION) await api.prepareHerdrSession();
      if (scope !== latest.current) return;
      const value = await api.ensureHerdrWorkspace(session, project.id, path);
      if (scope === latest.current) await move(value);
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
    transact(async () => {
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
    });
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
          onCreate={createSpace}
          onRefresh={refreshWorktrees}
          onSettings={() => setSettingsOpen(true)}
          onSyncLegacy={canSyncLegacy ? syncLegacy : undefined}
          workspaceActions={herdrWorkspaceActions({
            t,
            workspaceRows,
            filterId,
            setFilter,
            pendingOnly,
            togglePending,
            standaloneCount,
            showStandalone,
            toggleStandalone: () => setShowStandalone((value) => !value),
            newAgent:
              pane && !unavailable ? () => request("new", pane) : undefined,
          })}
        />
        {canSyncLegacy && syncNotice.message && (
          <p
            role={syncNotice.error ? "alert" : "status"}
            className={cn(
              "shrink-0 px-3 pb-2 text-xs",
              syncNotice.error ? "text-danger" : "text-muted",
            )}
          >
            {syncNotice.message}
          </p>
        )}
        {inventory?.installed === false && (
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
        {snapshot && (
          <>
            {!compact && (
              <HerdrLegacySidebarControls
                rows={workspaceRows}
                filterId={filterId}
                setFilter={setFilter}
                pendingOnly={pendingOnly}
                togglePending={togglePending}
                agents={snapshot.agents}
                newAgent={
                  pane && !busy && !unavailable
                    ? () => request("new", pane)
                    : undefined
                }
              />
            )}
            <div className="flex min-h-0 flex-1 flex-col">
              <section
                className="flex min-h-0 flex-col"
                style={{
                  flexBasis: agentsOpen ? `${share}%` : undefined,
                  flexGrow: agentsOpen ? 0 : 1,
                }}
                aria-label={t("herdr.workspaces")}
              >
                {!compact && <HerdrWorkspaceHeading spaces={spaces} />}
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
                      inventory?.core
                        ? (action, space) =>
                            setSpaceDialog({
                              action,
                              workspaceId: space.workspace_id,
                              label: space.label,
                            })
                        : undefined
                    }
                    onOpen={(id) =>
                      void open(id, lastPanes.current.get(`${session}:${id}`))
                    }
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
            disabled={busy || !inventory?.core || !inventory.installed}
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
