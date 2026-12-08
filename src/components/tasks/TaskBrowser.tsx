import {
  useCallback,
  useContext,
  useEffect,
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
import { TaskListPane } from "./TaskListPane";
import { PlatformAccountsProvider } from "../accounts/PlatformAccountsProvider";
import { TaskConnections } from "./TaskConnections";
const PlatformAccountsDialog = lazy(() =>
  import("../accounts/PlatformAccountsDialog").then((module) => ({
    default: module.PlatformAccountsDialog,
  })),
);
import { TaskDetails } from "./TaskDetails";
import type { ReviewAction } from "../../lib/taskReviewActions";
const TaskStartPanel = lazy(() => import("./TaskStartPanel"));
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
  serializeTaskFilters,
  taskSearchFilters,
} from "../../lib/taskSearch";
import { useActiveWorkspace } from "../../hooks/useActiveWorkspace";
import { WorkspaceFilesContext } from "../../hooks/useWorkspaceFiles";
import { taskPlatforms } from "@app/platforms";

function incompatibleTaskProjects(
  bindings: api.TaskBinding[],
  provider: api.TaskProvider | "all",
) {
  const incompatible = new Set<string>();
  if (provider !== "all") {
    for (const binding of bindings) incompatible.add(binding.project_id);
    for (const binding of bindings) {
      if (binding.provider === provider)
        incompatible.delete(binding.project_id);
    }
  }
  return incompatible;
}

export function TaskBrowser({ projects }: { projects: Project[] }) {
  const { t } = useTranslation();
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
  const [search, setSearch] = useState(initial.filters.text);
  const [selection, setSelection] = useState<{
    task: RepositoryTask;
    full: boolean;
  } | null>(null);
  const [taskRefresh, setTaskRefresh] = useState(0);
  const [startingTask, setStartingTask] = useState<{
    task: RepositoryTask;
    action?: ReviewAction;
  } | null>(null);
  const [launchBusy, setLaunchBusy] = useState(false);
  const listHidden = !!selection?.full && !startingTask;
  const startTask = (task: RepositoryTask, action?: ReviewAction) => {
    setSelection((previous) =>
      previous?.task.key === task.key &&
      previous.task.binding_id === task.binding_id
        ? previous
        : { task, full: false },
    );
    setStartingTask({ task, action });
  };
  if (projectScope.workspaceKey !== workspaceKey) {
    setProjectScope({
      workspaceKey,
      projectIds: workspaceId ? [workspaceId] : initial.projectIds,
    });
    setSelection(null);
    setStartingTask(null);
  }
  const returnFocus = useRef<HTMLElement | null>(null);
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
    });
  }, [provider, activeProjectIds, filters.text, appliedFilters]);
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
  );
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
    setStartingTask(null);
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
    setStartingTask(null);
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
  const closeStart = () => setStartingTask(null);
  const open = (task: RepositoryTask, trigger?: HTMLElement) => {
    if (trigger) returnFocus.current = trigger;
    if (
      selection?.task.binding_id === task.binding_id &&
      selection.task.key === task.key
    )
      return;
    if (startingTask) setStartingTask({ task });
    setSelection({ task, full: !trigger && !!selection?.full });
  };
  const close = () => {
    closeStart();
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
  const reviewLabel =
    provider === "gitlab" ? "MR" : provider === "github" ? "PR" : "PR / MR";
  const refresh = () =>
    void refreshBindings(remoteView !== null, true).catch((error) =>
      setSettingsError(api.taskFailure(error).message),
    );
  const activeProvider = remoteView ? remoteProvider : provider;
  const sharedToolbar = {
    connections,
    accountRefresh,
    onConnections: () => {
      setStartingTask(null);
      setConnections((value) => !value);
    },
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
            setStartingTask(null);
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
                        loading={loading}
                        projects={projects}
                        selectedTask={selection?.task}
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
                              onConnect={() => setConnections(true)}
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
                        key={`${selection.task.binding_id}/${selection.task.key}`}
                        task={selection.task}
                        full={!!selection.full || !!startingTask}
                        onClose={close}
                        onExpand={() =>
                          setSelection({ ...selection, full: true })
                        }
                        onUpdated={taskUpdated}
                        onStart={startTask}
                        items={items}
                        onNavigateIssue={open}
                        onCloseLaunch={startingTask ? closeStart : undefined}
                        launchBusy={launchBusy}
                        launchPanel={
                          startingTask && (
                            <Suspense fallback={null}>
                              <TaskStartPanel
                                key={`${startingTask.task.binding_id}/${startingTask.task.key}/${startingTask.action ?? "start"}`}
                                task={startingTask.task}
                                action={startingTask.action}
                                projects={projects}
                                onClose={closeStart}
                                onBusyChange={setLaunchBusy}
                              />
                            </Suspense>
                          )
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
