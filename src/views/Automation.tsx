import {
  AutomationGroups,
  type AutomationHost,
  type GroupScope,
  type TaskLink,
} from "../components/AutomationGroups";
import { automationMachines as AutomationMachines } from "@app/fleet-monitor";
import { herdrEnabled } from "@app/herdr";
import { SidebarVisibilityContext } from "../hooks/sidebarVisibility";
import { AutomationDeviceSidebar } from "../components/AutomationDeviceSidebar";
import { useAutomationAssignments } from "../hooks/useAutomationAssignments";
import { AutomationCustomActions } from "../components/AutomationCustomActions";
import { runAutomationAction } from "../lib/tauri";
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { RefreshCw, Plus, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAutomationProjects } from "../hooks/useAutomationProjects";
import { useAutomationNextRunRefresh } from "../hooks/useAutomationNextRunRefresh";
import { useAutomationOverview } from "../hooks/useAutomationOverview";
import { AutomationTaskDetail } from "../components/AutomationTaskDetail";
import { AutomationReadFeedback } from "../components/AutomationReadFeedback";
import {
  AutomationToolbar,
  type AutomationOriginFilter,
} from "../components/AutomationToolbar";
import { AutomationTaskTable } from "../components/AutomationTaskTable";
import { useAutomationTaskOrder } from "../hooks/useAutomationTaskOrder";
import {
  automationEditorResume,
  forgetAutomationEditor,
} from "../lib/automationEditorNavigation";
import { AutomationEditor } from "../components/AutomationEditor";
import { AutomationPageMenu } from "../components/AutomationPageMenu";
import { AutomationTaskActions } from "../components/AutomationTaskActions";
import { AutomationRemoveDialog } from "../components/AutomationRemoveDialog";
import { AutomationImportDialog } from "../components/AutomationImportDialog";
import { AutomationBackupNotice } from "../components/AutomationBackupNotice";
import { AutomationConfigInfoDialog } from "../components/AutomationConfigInfoDialog";
import { save as chooseExportFile } from "@tauri-apps/plugin-dialog";
import {
  saveAutomation,
  getAutomationCopyDraft,
  runAutomation,
  removeAutomation,
  exportAutomationPackage,
  migrateAutomationPackage,
  type AutomationTask,
  type AutomationDraft,
} from "../lib/tauri";
import { getErrorMessage } from "../lib/error";
import {
  automationProjectName,
  automationProjectKey,
  automationProjectOptions,
  filterAutomationTasks,
  HIDE_PAUSED,
  type AutomationSourceFilter,
} from "../lib/automation";
import { cn } from "../utils";
import { useApp } from "../context/AppContext";
import {
  AgentSidebarContext,
  useAgentContextSource,
} from "../hooks/useAgentSidebar";
import { automationDiagnosisRequest } from "../lib/automationDiagnosis";
import { automationOverviewRequest } from "../lib/automationContext";

const EMPTY_TASKS: AutomationTask[] = [];

export function Automation({ taskLink }: { taskLink?: TaskLink } = {}) {
  const context = useContext(SidebarVisibilityContext);
  const fleet = Boolean(context && herdrEnabled && AutomationMachines);
  return (
    <AutomationGroups fleet={fleet} taskLink={taskLink}>
      {(scope, reportHost) =>
        fleet && AutomationMachines ? (
          <AutomationMachines
            remoteSidebar={scope.remoteSidebar}
            onPick={scope.closeDirectory}
          >
            <LocalAutomation fleet scope={scope} />
          </AutomationMachines>
        ) : (
          <LocalAutomation
            fleet={false}
            scope={scope}
            reportHost={reportHost}
          />
        )
      }
    </AutomationGroups>
  );
}
function LocalAutomation({
  fleet,
  scope,
  reportHost,
}: {
  fleet: boolean;
  scope: GroupScope;
  reportHost?: (host: AutomationHost) => void;
}) {
  const { tools, projects: visibleProjects } = useApp();
  const agentSidebar = useContext(AgentSidebarContext);
  const [importing, setImporting] = useState(false);
  const { t, i18n } = useTranslation();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [resume, setResume] = useState(() =>
    automationEditorResume(location.state),
  );
  useEffect(() => {
    forgetAutomationEditor(location.state);
  }, [location.state]);
  const { data, loading, error, refresh, generation, restored } =
    useAutomationOverview(i18n.resolvedLanguage ?? i18n.language);
  useAutomationNextRunRefresh(data?.tasks, refresh);
  const { projects, activeProject, project, setProject } =
    useAutomationProjects(visibleProjects, generation);
  const [query, setQuery] = useState("");
  const [source, setSource] = useState<AutomationSourceFilter>("all");
  const [status, setStatus] = useState<string>(HIDE_PAUSED);
  const [hideBuiltin, setHideBuiltin] = useState(true);
  const [origin, setOrigin] = useState<AutomationOriginFilter>("agent_hub");
  const [groupRevision, setGroupRevision] = useState(-1);
  if (groupRevision !== scope.revision) {
    setGroupRevision(scope.revision);
    if (scope.ids) {
      if (scope.paused && status === HIDE_PAUSED) setStatus("all");
      setOrigin("agent_hub");
    }
  }
  const [editor, setEditor] = useState<
    AutomationTask | "create" | "restore" | null
  >(
    resume
      ? (resume.task ?? (resume.restoreBackup ? "restore" : "create"))
      : null,
  );
  const [removing, setRemoving] = useState<AutomationTask | null>(null);
  const [copyDraft, setCopyDraft] = useState<AutomationDraft | null>(
    resume?.draft ?? null,
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showConfigInfo, setShowConfigInfo] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const pending = useRef(false);
  const selectedId = params.get("task");
  const list = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const previousTask = useRef(selectedId);
  useEffect(() => {
    const previous = previousTask.current;
    previousTask.current = selectedId;
    if (!selectedId && previous) {
      const button = [
        ...(list.current?.querySelectorAll<HTMLButtonElement>(
          "button[data-automation-id]",
        ) ?? []),
      ].find((node) => node.dataset.automationId === previous);
      if (button) button.focus();
      else search.current?.focus();
    }
  }, [selectedId]);
  const openTask = (id: string) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.set("task", id);
        return next;
      },
      { state: { automationList: true } },
    );
  const backToList = () => {
    const state: unknown = location.state;
    if (
      state &&
      typeof state === "object" &&
      "automationList" in state &&
      state.automationList === true
    ) {
      navigate(-1);
    } else {
      setParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          next.delete("task");
          return next;
        },
        { replace: true },
      );
    }
  };
  const {
    sorted: sortedTasks,
    ready: orderReady,
    move: moveTask,
  } = useAutomationTaskOrder(data?.tasks ?? EMPTY_TASKS);
  const currentSource =
    source === "hermes" && !data?.hermes_installed ? "all" : source;
  const {
    localName,
    currentHost,
    hosts,
    pending: pendingMachines,
    taskCounts,
    matchesHost,
    setHost,
    projectOptions,
  } = useAutomationAssignments(data, sortedTasks, projects);
  const hostLabel = hosts.get(currentHost) ?? localName;
  useLayoutEffect(() => {
    reportHost?.({ id: currentHost, name: hostLabel });
  }, [reportHost, currentHost, hostLabel]);
  const matching = filterAutomationTasks(
    scope.ids
      ? sortedTasks.filter((task) => scope.ids?.has(task.id))
      : sortedTasks,
    query,
    currentSource,
    status,
    projects,
    hosts,
  ).filter((task) => origin === "all" || task.origin === origin);
  const visible = hideBuiltin
    ? matching.filter((task) => !task.is_builtin)
    : matching;
  // Keep the active project selectable even when other filters hide all its tasks.
  const { options, hasUnassigned } = automationProjectOptions(
    visible,
    projects,
    activeProject?.path,
  );
  const currentProject =
    (project === "none" && hasUnassigned) ||
    options.some((option) => option.value === project)
      ? project
      : "all";
  if (
    project !== currentProject &&
    data &&
    !loading &&
    !restored &&
    !error &&
    !data.issues.length
  ) {
    setProject(currentProject);
  }
  const matchesProject = (task: AutomationTask) =>
    currentProject === "all" ||
    automationProjectKey(task.project) === currentProject;
  const remoteOptions = [
    ...(data?.execution_devices ?? []).map((device) => (
      <option key={device.id} value={device.id}>
        {hosts.get(device.id)}
      </option>
    )),
    ...Array.from(pendingMachines, ([id, label]) => (
      <option key={id} value={id} disabled>
        {label}
      </option>
    )),
  ];
  if (!remoteOptions.length)
    remoteOptions.push(
      <option key="empty" disabled value="empty">
        {t("automation.syncScope.noPeers")}
      </option>,
    );
  const copyScope = useRef(0);
  useEffect(() => {
    copyScope.current++;
  }, [currentHost, selectedId]);
  const tasks = visible.filter(
    (task) => matchesProject(task) && matchesHost(task),
  );
  const hiddenCount = hideBuiltin
    ? matching.filter(
        (task) => task.is_builtin && matchesProject(task) && matchesHost(task),
      ).length
    : 0;
  const selected = restored
    ? undefined
    : data?.tasks.find((task) => task.id === selectedId);
  useAgentContextSource(
    () =>
      selected
        ? automationDiagnosisRequest(selected, i18n.language, t)
        : selectedId
          ? null
          : automationOverviewRequest(
              { tasks, issues: data?.issues ?? [], error },
              t,
            ),
    { enabled: !!selected || !selectedId },
  );
  const emptyMessage = loading
    ? "common.loading"
    : !data?.tasks.length && (error !== null || !!data?.issues.length)
      ? "automation.loadFailed"
      : data?.tasks.length
        ? "automation.noMatches"
        : "automation.empty";
  const perform = async (
    task: AutomationTask,
    action: () => Promise<unknown>,
    message?: string,
  ) => {
    if (pending.current) return false;
    pending.current = true;
    setBusyId(task.id);
    setActionError(null);
    setNotice(null);
    try {
      await action();
      if (message) setNotice(message);
      refresh();
      return true;
    } catch (cause) {
      setActionError(getErrorMessage(cause, t("automation.actionFailed")));
      return false;
    } finally {
      pending.current = false;
      setBusyId(null);
    }
  };
  const run = (task: AutomationTask) => {
    void perform(
      task,
      () => runAutomation(task.id),
      t("automation.runRequested"),
    );
  };
  const toggle = (task: AutomationTask) => {
    const definition = task.definition;
    if (definition)
      void perform(task, () =>
        saveAutomation(task.id, task.revision, {
          ...definition,
          enabled: !definition.enabled,
        }),
      );
  };
  const save = async (draft: AutomationDraft) => {
    const task = typeof editor === "object" ? editor : null;
    const id =
      editor === "restore"
        ? await saveAutomation(null, null, { ...draft, enabled: false })
        : await saveAutomation(task?.id ?? null, task?.revision ?? null, draft);
    setEditor(null);
    setCopyDraft(null);
    setResume(null);
    setActionError(null);
    setNotice(t("automation.saved"));
    refresh();
    if (selectedId !== id) openTask(id);
  };
  const feedback = (
    <>
      {restored && (
        <p role="status" className="text-xs text-muted">
          {t("automation.cachedList")}
        </p>
      )}
      <AutomationReadFeedback error={error} issues={data?.issues ?? []} />
      {actionError && !removing && (
        <p
          role="alert"
          className="rounded-lg border border-danger/30 bg-danger-bg p-3 text-sm text-danger"
        >
          {actionError}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm text-accent-light">
          {notice}
        </p>
      )}
    </>
  );
  const overlays = (
    <>
      {importing && (
        <AutomationImportDialog
          onClose={() => setImporting(false)}
          onImported={(id) => {
            refresh();
            openTask(id);
          }}
        />
      )}
      {(editor || copyDraft) && (
        <AutomationEditor
          key={
            copyDraft
              ? "copy"
              : typeof editor === "string"
                ? editor
                : editor?.id
          }
          task={typeof editor === "object" && editor ? editor : undefined}
          initialDraft={copyDraft ?? undefined}
          restoreBackup={editor === "restore"}
          initialInactivePrompt={resume?.inactivePrompt}
          deviceLabels={hosts}
          remoteOptions={remoteOptions}
          executionDevices={data?.execution_devices}
          hermesInstalled={data?.hermes_installed ?? false}
          onClose={() => {
            setEditor(null);
            setCopyDraft(null);
            setResume(null);
          }}
          onSave={save}
        />
      )}
      {removing && (
        <AutomationRemoveDialog
          task={removing}
          busy={busyId !== null}
          error={actionError}
          onClose={() => setRemoving(null)}
          onConfirm={async (deleteLocalData) => {
            const success = await perform(removing, () =>
              removeAutomation(removing.id, deleteLocalData),
            );
            if (success && selectedId) backToList();
            if (!success) return false;
          }}
        />
      )}
    </>
  );
  const actions = (task: AutomationTask, compact = false) => (
    <AutomationTaskActions
      task={task}
      compact={compact}
      busy={busyId !== null || restored}
      pending={busyId === task.id}
      onRun={() => run(task)}
      onEdit={() => setEditor(task)}
      onCopy={() => {
        void perform(task, async () => {
          const scope = copyScope.current;
          const draft = await getAutomationCopyDraft(task.id, task.revision);
          if (scope !== copyScope.current) return;
          setCopyDraft({
            ...draft,
            name: t("automation.copyName", { name: draft.name }),
          });
        });
      }}
      onToggle={() => toggle(task)}
      onRemove={() => {
        setActionError(null);
        setRemoving(task);
      }}
      onExport={() => {
        void perform(task, async () => {
          const path = await chooseExportFile({
            defaultPath: "automation.json",
            filters: [{ name: "JSON", extensions: ["json"] }],
          });
          if (path) await exportAutomationPackage(task.id, path);
        });
      }}
      onMigrate={() => {
        void perform(task, async () => {
          const id = await migrateAutomationPackage(task.id);
          openTask(id);
        });
      }}
    />
  );
  const sidebar = !fleet && (
    <AutomationDeviceSidebar
      hosts={hosts}
      counts={taskCounts}
      selected={currentHost}
      onSelect={(id) => {
        setHost(id);
        scope.closeDirectory();
        setProject("all");
        if (selectedId) backToList();
      }}
    />
  );
  if (selectedId)
    return (
      <>
        {sidebar}
        <AutomationTaskDetail
          scopeHeader={scope.header}
          refreshKey={generation}
          key={selectedId}
          task={selected}
          localName={localName}
          deviceLabels={hosts}
          projectName={automationProjectName(
            selected?.project ?? null,
            projects,
          )}
          loading={loading || (restored && error === null)}
          readFailed={error !== null || !!data?.issues.length}
          onBack={backToList}
          onRefresh={refresh}
          actions={
            selected && (
              <>
                {selected.status === "error" && agentSidebar && (
                  <button
                    type="button"
                    className="app-button-secondary"
                    aria-controls={
                      agentSidebar.visible ? agentSidebar.panelId : undefined
                    }
                    disabled={agentSidebar.busy}
                    onClick={(event) =>
                      agentSidebar.open(
                        automationDiagnosisRequest(selected, i18n.language, t),
                        event.currentTarget,
                      )
                    }
                  >
                    <Sparkles aria-hidden="true" size={15} />
                    {t("automation.diagnosis.open")}
                  </button>
                )}
                {actions(selected)}
                <AutomationCustomActions
                  key={selected.id}
                  task={selected}
                  busy={busyId !== null}
                  onPreview={async (action) => {
                    let preview = null;
                    await perform(selected, async () => {
                      if (selected.revision === null)
                        throw new Error(
                          t("automation.customActions.refreshFirst"),
                        );
                      const result = await runAutomationAction(
                        selected.id,
                        action.id,
                        selected.revision,
                        true,
                      );
                      if (!result.success || !result.preview)
                        throw new Error(
                          t("automation.customActions.previewFailed"),
                        );
                      preview = result.preview;
                    });
                    return preview;
                  }}
                  onExecute={(action, token) =>
                    perform(
                      selected,
                      async () => {
                        if (selected.revision === null)
                          throw new Error(
                            t("automation.customActions.refreshFirst"),
                          );
                        const result = await runAutomationAction(
                          selected.id,
                          action.id,
                          selected.revision,
                          false,
                          token,
                        );
                        refresh();
                        if (!result.success)
                          throw new Error(
                            t("automation.customActions.failed", {
                              name: action.name,
                            }) +
                              " " +
                              result.message,
                          );
                      },
                      t("automation.customActions.completed", {
                        name: action.name,
                      }),
                    )
                  }
                />
              </>
            )
          }
        >
          {feedback}
        </AutomationTaskDetail>
        {overlays}
      </>
    );
  return (
    <div
      ref={list}
      className={cn(
        "app-page automation-list",
        scope.wide && "automation-full-columns",
      )}
    >
      {sidebar}
      <header className="flex flex-wrap items-center justify-between gap-2">
        {scope.header}
        <div className="sr-only">
          <h1 className="app-page-title">{t("automation.title")}</h1>
          <p className="app-page-subtitle">{t("automation.subtitle")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setImporting(true)}
            className="app-button-secondary"
          >
            {t("automation.importPackage")}
          </button>
          <button
            type="button"
            onClick={refresh}
            disabled={loading}
            className="app-button-secondary focus-visible:ring-2 focus-visible:ring-accent"
          >
            <RefreshCw
              aria-hidden="true"
              className={cn("h-3.5 w-3.5", loading && "animate-spin")}
            />
            {t("automation.refresh")}
          </button>
          <button
            type="button"
            onClick={() => setEditor("create")}
            className="app-button-primary focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Plus aria-hidden="true" className="h-4 w-4" />
            {t("automation.create")}
          </button>
          <AutomationPageMenu
            onRestore={() => setEditor("restore")}
            onConfiguration={() => setShowConfigInfo(true)}
            onError={setActionError}
          />
        </div>
      </header>
      {showConfigInfo && (
        <AutomationConfigInfoDialog
          tasks={data?.tasks ?? []}
          onEdit={(task) => setEditor(task)}
          onClose={() => setShowConfigInfo(false)}
        />
      )}
      <AutomationToolbar
        query={query}
        onQuery={setQuery}
        source={currentSource}
        onSource={setSource}
        origin={origin}
        onOrigin={setOrigin}
        hideBuiltin={hideBuiltin}
        onToggleBuiltin={() => setHideBuiltin((value) => !value)}
        hermesInstalled={data?.hermes_installed ?? false}
        shown={tasks.length}
        hiddenCount={hiddenCount}
        searchRef={search}
      />
      {feedback}
      <AutomationTaskTable
        showOrigin={origin === "all"}
        assignment={{
          localName,
          deviceLabels: hosts,
          remoteOptions,
          devices: data?.execution_devices ?? [],
          busy: busyId !== null || restored,
          projectOptions,
          save: async (task, draft) => {
            const success = await perform(
              task,
              () => saveAutomation(task.id, task.revision, draft),
              t("automation.saved"),
            );
            if (
              success &&
              currentProject !== "all" &&
              currentProject !== automationProjectKey(draft.workdir)
            )
              setProject("all");
            if (
              success &&
              (task.needs_assignment ||
                draft.execution_device?.id !==
                  task.definition?.execution_device?.id)
            ) {
              setHost((host) => (host === currentHost ? "all" : host));
              if (status !== HIDE_PAUSED)
                setStatus((value) => (value === status ? "all" : value));
            }
            return success;
          },
        }}
        host={currentHost}
        hosts={hosts}
        onHost={setHost}
        status={status}
        onStatus={setStatus}
        project={currentProject}
        projectOptions={options}
        hasUnassigned={hasUnassigned}
        onProject={setProject}
        tasks={tasks}
        projects={projects}
        tools={tools}
        loading={loading}
        emptyMessage={emptyMessage}
        reorderDisabled={!orderReady}
        onOpen={openTask}
        onReorder={(activeId, overId) => {
          void moveTask(activeId, overId).catch((cause: unknown) =>
            setActionError(
              getErrorMessage(cause, t("automation.reorderFailed")),
            ),
          );
        }}
        actions={(task) => actions(task, true)}
      />
      <AutomationBackupNotice />
      <p className="text-xs leading-6 text-muted">
        {t("automation.managementNote")}
      </p>
      {overlays}
    </div>
  );
}
