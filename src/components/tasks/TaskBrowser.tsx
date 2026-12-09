import { taskPageContext } from "./taskPageContext";
import {
  AgentSidebarContext,
  useAgentPageContext,
} from "../../hooks/useAgentSidebar";
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  lazy,
  Suspense,
} from "react";
import { useTranslation } from "react-i18next";
import * as api from "../../lib/tauri";
import type { Project, RepositoryTask, TaskFilters } from "../../lib/tauri";
import { openUrl } from "@tauri-apps/plugin-opener";
import { WorkspaceToolbar } from "../WorkspaceToolbar";
import { TaskToolbar } from "./TaskToolbar";
import { TaskProjectIcon } from "./TaskProjectSelect";
import { TaskSelectedProjects } from "./TaskSelectedProjects";
import { TaskWorkspaceSidebar } from "./TaskWorkspaceSidebar";
import { SchedulesWorkspace } from "./SchedulesWorkspace";
import { TaskSourceAlerts } from "./TaskSourceAlerts";
import { RunnerWorkspace } from "./RunnerWorkspace";
import { TaskListEmpty, TaskListTable } from "./TaskListTable";
import { useTaskAgentRuns } from "../../hooks/useTaskAgentRuns";
import { currentTaskAgentRun } from "../../lib/taskAgentRun";
import { taskRunPrefix } from "../../lib/taskPrompt";
import { TaskListPane } from "./TaskListPane";
import { PlatformAccountsProvider } from "../accounts/PlatformAccountsProvider";
import { TaskConnections } from "./TaskConnections";
const PlatformAccountsDialog = lazy(() =>
  import("../accounts/PlatformAccountsDialog").then((module) => ({
    default: module.PlatformAccountsDialog,
  })),
);
import { TaskDetails, type TaskLaunchRequest } from "./TaskDetails";
import type { ReviewAction } from "../../lib/taskReviewActions";
import { useRepositoryTasks } from "./useRepositoryTasks";
import { useIssueCounts } from "./useIssueCounts";
import {
  readTaskViewPreferences,
  saveTaskViewPreferences,
} from "../../lib/taskViewPreferences";
import "./TaskBrowser.css";
import { cn } from "../../utils";
import {
  changeTaskFilters,
  defaultTaskFilters,
  incompatibleTaskProjects,
  serializeTaskFilters,
  taskSearchFilters,
} from "../../lib/taskSearch";
import { useActiveWorkspace } from "../../hooks/useActiveWorkspace";
import { WorkspaceFilesContext } from "../../hooks/useWorkspaceFiles";
import { taskPlatforms } from "@app/platforms";

export function TaskBrowser({ projects }: { projects: Project[] }) {
  const { t } = useTranslation();
  const agentSidebar = useContext(AgentSidebarContext);
  const [bindings, setBindings] = useState<api.TaskBinding[]>([]);
  const [connections, setConnections] = useState(false);
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [accountRefresh, setAccountRefresh] = useState(0);
  const [remoteAccountRevision, setRemoteAccountRevision] = useState(0);
  const [settingsError, setSettingsError] = useState("");
  const [discovering, setDiscovering] = useState(true);
  const [initial] = useState(() => {
    const saved = readTaskViewPreferences();
    const filters = taskSearchFilters(saved.filters);
    return {
      ...saved,
      filters: { ...filters, text: serializeTaskFilters(filters) },
    };
  });
  const workspace = useActiveWorkspace(projects);
  const inWorkspace = useContext(WorkspaceFilesContext) !== null;
  const workspaceId = inWorkspace ? workspace.project?.id : undefined;
  const workspaceKey = JSON.stringify([
    workspaceId,
    inWorkspace ? workspace.path : undefined,
  ]);
  const [provider, setProvider] = useState(initial.provider);
  const [runnerProvider, setRunnerProvider] = useState<
    api.TaskProvider | "all"
  >("all");
  const [scheduleProvider, setScheduleProvider] = useState<
    api.TaskProvider | "all"
  >("all");
  const [remoteView, setRemoteView] = useState<"runner" | "schedules" | null>(
    null,
  );
  const remoteProvider =
    remoteView === "schedules" ? scheduleProvider : runnerProvider;
  const [projectScope, setProjectScope] = useState({
    workspaceKey,
    projectIds: workspaceId ? [workspaceId] : initial.projectIds,
  });
  const projectIds = projectScope.projectIds;
  const [filters, setFilters] = useState<TaskFilters>(initial.filters);
  const [sort, setSort] = useState(initial.sort);
  const [search, setSearch] = useState(initial.filters.text);
  const [selection, setSelection] = useState<{
    task: RepositoryTask;
    full: boolean;
    launchRequest?: TaskLaunchRequest;
  } | null>(null);
  const [taskRefresh, setTaskRefresh] = useState(0);
  const launchBusy = !!agentSidebar?.taskLaunchVisible && agentSidebar.busy;
  const listHidden = !!selection?.full;
  const returnFocus = useRef<HTMLElement | null>(null);
  const startTask = (
    task: RepositoryTask,
    trigger: HTMLElement,
    action?: ReviewAction,
  ) => {
    if (agentSidebar?.busy) return;
    returnFocus.current = trigger;
    setSelection((previous) =>
      previous?.task.key === task.key &&
      previous.task.binding_id === task.binding_id
        ? {
            ...previous,
            task: task.kind === "review" ? task : previous.task,
            launchRequest: { action },
          }
        : { task, full: false, launchRequest: { action } },
    );
    agentSidebar?.openTaskLaunch(trigger);
  };
  const registerTaskDetail = agentSidebar?.registerTaskDetail;
  const sidebarRoute = agentSidebar?.route;
  const hasVisibleTask = !!selection && !connections && !remoteView;
  useLayoutEffect(() => {
    if (hasVisibleTask && sidebarRoute !== undefined)
      return registerTaskDetail?.(sidebarRoute);
  }, [registerTaskDetail, hasVisibleTask, sidebarRoute]);
  if (projectScope.workspaceKey !== workspaceKey) {
    setProjectScope({
      workspaceKey,
      projectIds: workspaceId ? [workspaceId] : initial.projectIds,
    });
    setSelection(null);
  }
  const refreshBindings = useCallback(
    async (recheckIdentity = false, refreshAccounts = !recheckIdentity) => {
      setDiscovering(true);
      try {
        const next = await api.getTaskBindings(recheckIdentity);
        setBindings(next);
        if (refreshAccounts) setAccountRefresh((value) => value + 1);
        setSettingsError("");
      } finally {
        setDiscovering(false);
      }
    },
    [],
  );
  useEffect(() => {
    let disposed = false;
    void api
      .getTaskBindings()
      .then((next) => {
        if (!disposed) setBindings(next);
      })
      .catch((error) => {
        if (!disposed) setSettingsError(api.taskFailure(error).message);
      })
      .finally(() => {
        if (!disposed) setDiscovering(false);
      });
    return () => {
      disposed = true;
    };
  }, []);
  useEffect(() => {
    const timer = setTimeout(
      () =>
        setFilters((previous) =>
          previous.text === search ? previous : { ...previous, text: search },
        ),
      250,
    );
    return () => clearTimeout(timer);
  }, [search]);
  const activeProjectIds = useMemo(
    () =>
      discovering
        ? projectIds
        : projectIds.filter((id) =>
            projects.some((project) => project.id === id),
          ),
    [discovering, projectIds, projects],
  );
  const appliedFilters = useMemo(
    () =>
      taskSearchFilters({
        ...defaultTaskFilters,
        kind: filters.kind,
        state: "all",
        text: filters.text,
      }),
    [filters],
  );
  useEffect(() => {
    saveTaskViewPreferences({
      provider,
      projectIds: activeProjectIds,
      filters: { ...appliedFilters, text: filters.text },
      sort,
    });
  }, [provider, activeProjectIds, filters.text, appliedFilters, sort]);
  const projectBindings = useMemo(
    () =>
      bindings.filter(
        (binding) =>
          !activeProjectIds.length ||
          activeProjectIds.includes(binding.project_id),
      ),
    [bindings, activeProjectIds],
  );
  const selectedBindings = useMemo(
    () =>
      projectBindings.filter(
        (binding) => provider === "all" || binding.provider === provider,
      ),
    [projectBindings, provider],
  );
  const incompatible = incompatibleTaskProjects(bindings, provider);
  const mismatchedProjects = projects.filter(
    (project) =>
      activeProjectIds.includes(project.id) && incompatible.has(project.id),
  );
  const taskProjects = projects.filter(
    (project) =>
      !incompatible.has(project.id) || activeProjectIds.includes(project.id),
  );
  const { sources, items, load, discoveringSources } = useRepositoryTasks(
    selectedBindings,
    appliedFilters,
    taskRefresh,
    remoteAccountRevision,
    sort,
  );
  const agentRuns = useTaskAgentRuns(
    !connections && remoteView === null && (items.length > 0 || !!selection),
  );
  const selectedRun = selection
    ? currentTaskAgentRun(agentRuns, taskRunPrefix(selection.task))
    : undefined;
  const issueCounts = useIssueCounts(
    selectedBindings,
    appliedFilters,
    taskRefresh,
    remoteAccountRevision,
    !connections && remoteView === null,
  );
  const remoteBindings = useMemo(
    () =>
      projectBindings.filter(
        (binding) =>
          remoteProvider === "all" || binding.provider === remoteProvider,
      ),
    [projectBindings, remoteProvider],
  );
  const changeFilters = (patch: Partial<TaskFilters>) => {
    const next = changeTaskFilters(
      {
        ...defaultTaskFilters,
        kind: appliedFilters.kind,
        state: "all",
        text: search,
      },
      patch,
    );
    const text = serializeTaskFilters(next);
    setFilters({ ...next, text });
    setSearch(text);
    setSelection(null);
  };
  const changeProjects = (value: string[]) => {
    setProjectScope({ workspaceKey, projectIds: value });
    setSelection(null);
  };
  const changeProvider = (value: typeof provider) => {
    if (value === provider) return;
    const excluded = incompatibleTaskProjects(bindings, value);
    changeProjects(activeProjectIds.filter((id) => !excluded.has(id)));
    setProvider(value);
  };
  const taskUpdated = (task: RepositoryTask) => {
    setSelection((previous) =>
      previous?.task.key === task.key ? { ...previous, task } : previous,
    );
    setTaskRefresh((value) => value + 1);
  };
  const open = (task: RepositoryTask, trigger?: HTMLElement) => {
    if (trigger) returnFocus.current = trigger;
    if (
      selection?.task.binding_id === task.binding_id &&
      selection.task.key === task.key
    )
      return;
    setSelection({ task, full: !trigger && !!selection?.full });
  };
  const close = () => {
    setSelection(null);
    requestAnimationFrame(
      () => returnFocus.current?.isConnected && returnFocus.current.focus(),
    );
  };
  const loading =
    discovering ||
    discoveringSources ||
    sources.some((source) => source.loading);
  const loadingMore = sources.some(
    (source) => source.loading && source.nextPage > 1,
  );
  const openRepository = (
    repository: Pick<api.TaskBinding, "host" | "repository">,
  ) =>
    void openUrl(
      `https://${repository.host}/${repository.repository.split("/").map(encodeURIComponent).join("/")}`,
    ).catch((error) => setSettingsError(api.taskFailure(error).message));
  const selectedProjects = projects.filter(
    (project) =>
      !activeProjectIds.length || activeProjectIds.includes(project.id),
  );
  const projectTitle = (label: string) => (
    <div className="flex min-w-0 max-w-[45%] items-center gap-3">
      <h1 className="shrink-0 text-lg font-semibold">{label}</h1>
      {selectedProjects.length > 0 && (
        <TaskSelectedProjects
          compact
          projects={selectedProjects}
          projectIcon={(id) => <TaskProjectIcon bindings={bindings} id={id} />}
        />
      )}
    </div>
  );
  useAgentPageContext(() =>
    taskPageContext(t, {
      task: !connections && !remoteView ? selection?.task : undefined,
      provider: remoteView ? remoteProvider : provider,
      view: connections ? "connections" : (remoteView ?? appliedFilters.kind),
      projects: selectedProjects,
      taskProject: projects.find(({ id }) => id === selection?.task.project_id),
      allProjects: activeProjectIds.length === 0,
      visibleItems: loading ? undefined : items.length,
    }),
  );
  const reviewLabel =
    provider === "gitlab" ? "MR" : provider === "github" ? "PR" : "PR / MR";
  const refresh = () =>
    void refreshBindings(remoteView !== null, true).catch((error) =>
      setSettingsError(api.taskFailure(error).message),
    );
  const activeProvider = remoteView ? remoteProvider : provider;
  const showConnections = () => setConnections(true);
  const sharedToolbar = {
    accountRefresh,
    onAccounts: () => setAccountsOpen(true),
  };
  const remoteScopeKey = JSON.stringify([
    workspaceKey,
    activeProjectIds,
    remoteProvider,
    remoteAccountRevision,
  ]);
  const remoteToolbar = {
    ...sharedToolbar,
    provider: remoteProvider,
    onProvider:
      remoteView === "schedules" ? setScheduleProvider : setRunnerProvider,
    onRefresh: refresh,
  };
  const settingsNotice = settingsError && (
    <p role="alert" className="my-3 text-xs text-danger">
      {settingsError}
      <button type="button" onClick={refresh}>
        {t("common.retry")}
      </button>
    </p>
  );
  const connectionsPanel = connections && (
    <TaskConnections
      projects={projects}
      bindings={bindings}
      onChanged={refreshBindings}
      onClose={() => setConnections(false)}
    />
  );
  return (
    <PlatformAccountsProvider refreshKey={accountRefresh}>
      <div className="flex min-h-0 min-w-0 flex-1 gap-3 [container:task-area/inline-size]">
        <TaskWorkspaceSidebar
          view={connections ? "connections" : (remoteView ?? "tasks")}
          projects={projects}
          bindings={bindings}
          projectIds={activeProjectIds}
          onProjects={(ids) => {
            if (!launchBusy) changeProjects(ids);
          }}
          onView={(view) => {
            if (launchBusy) return;
            setConnections(view === "connections");
            if (view === "connections") return;
            setSelection(null);
            if (view === "runner" || view === "schedules") {
              setRemoteView(view);
              return;
            }
            setRemoteView(null);
          }}
        />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col [container:task-workspace/inline-size]">
          {connections ? (
            <>
              <WorkspaceToolbar>
                <h1 className="text-lg font-semibold">
                  {t("tasks.platformConnections")}
                </h1>
              </WorkspaceToolbar>
              {settingsNotice}
              <div className="min-h-0 flex-1 overflow-auto">
                {connectionsPanel}
              </div>
            </>
          ) : (
            <>
              {!remoteView && (
                <div inert={launchBusy}>
                  <TaskToolbar
                    {...sharedToolbar}
                    provider={provider}
                    discovering={discovering}
                    projectIds={activeProjectIds}
                    projects={taskProjects}
                    incompatibleProjectIds={incompatible}
                    bindings={bindings}
                    reviewLabel={reviewLabel}
                    taskIdentities={sources.flatMap(({ binding, identity }) =>
                      identity
                        ? [
                            {
                              provider: binding.provider,
                              host: binding.host,
                              username: identity,
                            },
                          ]
                        : [],
                    )}
                    filters={appliedFilters}
                    issueCounts={issueCounts}
                    items={items}
                    search={search}
                    loading={loading}
                    loadingMore={loadingMore}
                    notice={
                      !discovering &&
                      !settingsError &&
                      selectedBindings.length === 0 &&
                      mismatchedProjects.length > 0 && (
                        <p role="alert" className="mb-2 text-xs text-warning">
                          {t(
                            activeProjectIds.length > 1
                              ? "tasks.providerMismatchSelection"
                              : "tasks.providerMismatch",
                            {
                              projects: mismatchedProjects
                                .map((project) => project.name)
                                .join(", "),
                              current: taskPlatforms.find(
                                (platform) => platform.id !== provider,
                              )?.label,
                              selected: taskPlatforms.find(
                                (platform) => platform.id === provider,
                              )?.label,
                            },
                          )}
                        </p>
                      )
                    }
                    onProvider={changeProvider}
                    onProjects={changeProjects}
                    onFilters={changeFilters}
                    onSearch={setSearch}
                    onRefresh={refresh}
                    onOpenRepository={openRepository}
                  />
                </div>
              )}
              {!remoteView && settingsNotice}
              {remoteView === "schedules" ? (
                <SchedulesWorkspace
                  bindings={remoteBindings}
                  title={projectTitle(t("schedules.title"))}
                  discovering={discovering}
                  notice={settingsNotice}
                  scopeKey={remoteScopeKey}
                  refreshKey={accountRefresh}
                  toolbar={remoteToolbar}
                />
              ) : remoteView === "runner" ? (
                <RunnerWorkspace
                  bindings={remoteBindings}
                  projects={projects}
                  title={projectTitle(t("runners.title"))}
                  discovering={discovering}
                  notice={settingsNotice}
                  scopeKey={remoteScopeKey}
                  refreshKey={accountRefresh}
                  toolbar={remoteToolbar}
                  onConnect={showConnections}
                />
              ) : (
                <>
                  <TaskSourceAlerts sources={sources} load={load} />
                  <div
                    className={cn(
                      "flex min-h-0 flex-1 gap-3",
                      selection && !listHidden && "task-workspace-with-details",
                    )}
                  >
                    <TaskListPane hidden={listHidden} inert={launchBusy}>
                      <TaskListTable
                        items={items}
                        agentRuns={agentRuns}
                        loading={loading}
                        projects={projects}
                        selectedTask={selection?.task}
                        filters={appliedFilters}
                        sort={sort}
                        onSort={setSort}
                        onFilters={changeFilters}
                        onOpen={open}
                        onOpenRepository={openRepository}
                        onUpdated={taskUpdated}
                        onStart={startTask}
                        empty={
                          !settingsError &&
                          !sources.some((source) => source.error) && (
                            <TaskListEmpty
                              connected={selectedBindings.length > 0}
                              mismatch={mismatchedProjects.length > 0}
                              onConnect={showConnections}
                            />
                          )
                        }
                      />
                      {sources.some((source) => source.hasMore) && (
                        <button
                          type="button"
                          disabled={loading}
                          className="app-button-secondary m-2"
                          onClick={() =>
                            sources
                              .filter((source) => source.hasMore)
                              .forEach(
                                (source) =>
                                  void load(source.binding, source.nextPage),
                              )
                          }
                        >
                          {t(
                            loadingMore
                              ? "tasks.loadingMore"
                              : "tasks.loadMore",
                          )}
                        </button>
                      )}
                    </TaskListPane>
                    {selection && (
                      <TaskDetails
                        agentRun={selectedRun}
                        key={`${selection.task.binding_id}/${selection.task.key}`}
                        task={selection.task}
                        full={selection.full}
                        projects={projects}
                        onClose={close}
                        onExpand={() =>
                          setSelection({ ...selection, full: true })
                        }
                        onUpdated={taskUpdated}
                        items={items}
                        onNavigateIssue={open}
                        launchRequest={selection.launchRequest}
                        launchBusy={launchBusy}
                        onDefaultLaunch={() =>
                          setSelection((previous) => {
                            if (!previous) return previous;
                            const selected = previous.task;
                            const latest =
                              selected.kind === "review"
                                ? items.find(
                                    (item) =>
                                      item.binding_id === selected.binding_id &&
                                      item.key === selected.key,
                                  )
                                : undefined;
                            return {
                              ...previous,
                              task: latest ?? selected,
                              launchRequest: undefined,
                            };
                          })
                        }
                      />
                    )}
                  </div>
                </>
              )}
            </>
          )}
          {accountsOpen && (
            <Suspense fallback={null}>
              <PlatformAccountsDialog
                initialProvider={
                  activeProvider === "all" ? undefined : activeProvider
                }
                onChanged={async () => {
                  setRemoteAccountRevision((value) => value + 1);
                  void refreshBindings(true).catch((error) =>
                    setSettingsError(api.taskFailure(error).message),
                  );
                }}
                onClose={() => setAccountsOpen(false)}
              />
            </Suspense>
          )}
        </div>
      </div>
    </PlatformAccountsProvider>
  );
}
