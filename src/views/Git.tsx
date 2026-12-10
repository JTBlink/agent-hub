import { useAgentPageContext } from "../hooks/useAgentSidebar";
import { isPreviewableImage } from "../features/image-preview";
import { toast } from "sonner";
import { useLocation } from "react-router-dom";
import { useActiveWorkspace } from "../hooks/useActiveWorkspace";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useRef, useState, useContext } from "react";
import { useTranslation } from "react-i18next";
import { ResizableSidebar } from "../components/ResizableSidebar";
import { VerticalSplit } from "../components/VerticalSplit";
import { SidebarVisibilityContext } from "../hooks/sidebarVisibility";
import { GitEditorVisibilityContext } from "../hooks/gitEditorVisibility";
import { useApp } from "../context/AppContext";
import {
  commitProjectGit,
  discardProjectGitChanges,
  setProjectGitStaged,
  getProjectGitDiff,
  type GitFile,
  type GitFileHistoryRequest,
  runProjectGitAction,
  type GitRepositoryAction,
} from "../lib/gitApi";
import { GitDiscardDialog } from "../components/git/GitDiscardDialog";
import { GitTagActionsProvider } from "../components/git/GitTagActionsProvider";
import { getErrorMessage } from "../lib/error";
import { invalidateProjectGitStatus } from "../lib/projectGitStatus";
import { listenForWorktreeFileSaved } from "../lib/worktreeFileEvents";
import { useProjectGitStatus } from "../hooks/useProjectGitStatus";
import { GitNoRepository } from "../components/git/GitNoRepository";
import { groupGitChanges } from "../lib/gitChanges";
import { GitChangeFileMenu } from "../components/git/GitChangeFileMenu";
import { GitChanges, type GitSelection } from "../components/git/GitChanges";
import { GitFileMove } from "../components/git/GitFileMove";
import { GitEditorWorkspace } from "../components/git/GitEditorWorkspace";
import { useGitEditors } from "../hooks/useGitEditors";
import { GitHistory } from "../components/git/GitHistory";
import { GitCommitForm } from "../components/git/GitCommitForm";
import { GitStatusBar } from "../components/git/GitStatusBar";
import { GitSourceControlToolbar } from "../components/git/GitSourceControlToolbar";
import { GitFileEditor } from "../components/git/GitFileEditor";
import { GitErrorBanner } from "../components/git/GitErrorBanner";
import "../components/git/git.css";

export function Git() {
  const { t } = useTranslation();
  const { projects, loading: projectsLoading, appError } = useApp();
  const sidebarVisibility = useContext(SidebarVisibilityContext);
  const setGitEditorVisible = useContext(GitEditorVisibilityContext);
  const { project, path: root } = useActiveWorkspace(projects);
  const activeId = project?.id;
  const [discardTarget, setDiscardTarget] = useState<{
    projectId: string;
    root?: string;
    paths: string[];
  }>();
  const [revision, setRevision] = useState(0);
  const [selection, setSelection] = useState<GitSelection>();
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [actionType, setActionType] = useState<
    "stage" | "commit" | "sync" | "tag" | GitRepositoryAction
  >();
  const [tree, setTree] = useState(true);
  const busy = actionType !== undefined;
  const actionLock = useRef(false);
  const changesRef = useRef<HTMLElement>(null);
  const [sidebarHeader, setSidebarHeader] = useState<HTMLElement | null>(null);
  const [sidebarWidth, setSidebarWidth] = useState(280);
  const [actionError, setActionError] = useState<string>();
  const [fileView, setFileView] = useState(false);
  const scope = JSON.stringify([activeId, root]);
  const editors = useGitEditors(scope);
  const { openFileHistory } = editors;
  const location = useLocation();
  const historyRequest: GitFileHistoryRequest | undefined =
    location.state?.gitFileHistory;
  const handledHistory = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (
      !historyRequest ||
      handledHistory.current === location.key ||
      historyRequest.projectId !== activeId ||
      historyRequest.worktreePath !== root
    )
      return;
    handledHistory.current = location.key;
    openFileHistory(historyRequest.path);
  }, [historyRequest, location.key, activeId, root, openFileHistory]);
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const [previousScope, setPreviousScope] = useState(scope);
  if (previousScope !== scope) {
    setPreviousScope(scope);
    setSelection(undefined);
    setFileView(false);
    setActionError(undefined);
    setDiscardTarget(undefined);
  }
  const {
    status: snapshot,
    error,
    loading,
  } = useProjectGitStatus(activeId, root, revision);
  const noRepository = snapshot === null;
  const status = snapshot ?? undefined;
  const gitError = actionError || error;
  const editorVisible =
    !noRepository &&
    (!activeId ||
      editors.graph ||
      !!editors.historyPath ||
      editors.files.length > 0 ||
      !!selection ||
      !!gitError);
  useEffect(() => {
    setGitEditorVisible?.(editorVisible);
    return () => setGitEditorVisible?.(false);
  }, [editorVisible, setGitEditorVisible]);
  const diffKey = JSON.stringify([scope, selection, revision]);
  const [diffResult, setDiffResult] = useState<{
    key: string;
    content?: string;
    error?: string;
  }>();
  const diff = diffResult?.key === diffKey ? diffResult.content : undefined;
  const diffError = diffResult?.key === diffKey ? diffResult.error : undefined;
  const refresh = useCallback(
    () => setRevision((value) => value + 1),
    [setRevision],
  );
  const requestRefresh = () => {
    if (activeId) invalidateProjectGitStatus(activeId, root);
    refresh();
  };
  useEffect(() => {
    const stopListening = listenForWorktreeFileSaved(
      refresh,
      activeId ? { projectId: activeId, worktreePath: root } : undefined,
    );
    window.addEventListener("focus", refresh);
    window.addEventListener("project-git-changed", refresh);
    return () => {
      stopListening();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("project-git-changed", refresh);
    };
  }, [activeId, refresh, root]);
  useEffect(() => {
    if (
      !activeId ||
      !selection ||
      fileView ||
      isPreviewableImage(selection.path)
    )
      return;
    let cancelled = false;
    const request = getProjectGitDiff(
      activeId,
      root,
      selection.path,
      selection.staged,
    );
    void request.then(
      (content) => {
        if (!cancelled) setDiffResult({ key: diffKey, content });
      },
      (cause) => {
        if (!cancelled)
          setDiffResult({
            key: diffKey,
            error: getErrorMessage(cause, t("common.error")),
          });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [activeId, root, selection, fileView, diffKey, t]);
  const files = status?.files ?? [];
  const { stagedFiles, unstagedFiles } = groupGitChanges(files);
  const branch =
    status?.branch ??
    status?.head?.slice(0, 8) ??
    t(status ? "git.unborn" : "common.loading");
  useAgentPageContext(() => ({
    id: `git:${scope}`,
    title: "Git",
    workspace:
      project && root ? { projectId: project.id, path: root } : undefined,
    fields: [
      { label: t("agentSidebar.project"), value: project?.name },
      { label: t("agentSidebar.directory"), value: root },
      { label: t("settings.gitBranch"), value: status?.branch },
      { label: t("git.stagedChanges"), value: status && stagedFiles.length },
      { label: t("git.changes"), value: status && unstagedFiles.length },
      { label: t("git.file"), value: selection?.path ?? editors.historyPath },
    ],
  }));

  async function runAction(
    action: () => Promise<void>,
    type: "stage" | "commit" | "sync" | "tag" | GitRepositoryAction = "stage",
  ) {
    if (actionLock.current) return false;
    actionLock.current = true;
    setActionType(type);
    setActionError(undefined);
    const actionScope = scope;
    const noticeId =
      type !== "stage" && type !== "commit"
        ? toast.loading(t("git.actions.running"))
        : undefined;
    let completed = false;
    try {
      await action();
      if (noticeId !== undefined && currentScope.current === actionScope) {
        toast.success(t("git.actions.completed"), { id: noticeId });
        completed = true;
      }
      refresh();
      return true;
    } catch (cause) {
      if (activeId) invalidateProjectGitStatus(activeId, root);
      if (currentScope.current === actionScope)
        setActionError(getErrorMessage(cause, t("common.error")));
      refresh();
      return false;
    } finally {
      if (noticeId !== undefined && !completed) toast.dismiss(noticeId);
      actionLock.current = false;
      setActionType(undefined);
    }
  }
  const syncChanges = () => {
    if (!activeId) return;
    void runAction(async () => {
      await runProjectGitAction(activeId, root, "pull");
      if (currentScope.current !== scope) return;
      await runProjectGitAction(activeId, root, "push");
    }, "sync");
  };
  // A refresh may move a file between groups or remove it after a commit.
  useEffect(() => {
    if (
      status &&
      selection &&
      !status.files.some(
        (file) =>
          file.path === selection.path &&
          (selection.staged ? file.staged : file.unstaged || file.conflicted),
      )
    ) {
      setSelection(undefined);
      setFileView(false);
    }
  }, [status, selection]);
  const changeProps = {
    tree,
    selection,
    busy: busy || loading,
    batchLimited: !!status?.truncated,
    onSelect: (next: GitSelection) => {
      editors.select("working");
      setSelection(next);
      setFileView(false);
    },
    onDiscard: (paths: string[]) => {
      setActionError(undefined);
      if (activeId) setDiscardTarget({ projectId: activeId, root, paths });
    },
    onStage: (paths: string[], staged: boolean) => {
      if (activeId)
        void runAction(() =>
          setProjectGitStaged(activeId, root, paths, staged),
        );
    },
  };
  const renderChangeFile =
    (staged: boolean) => (file: GitFile, children: React.ReactNode) => (
      <GitChangeFileMenu
        projectId={activeId!}
        root={root}
        head={status?.head}
        file={file}
        staged={staged}
        busy={changeProps.busy}
        onSelect={changeProps.onSelect}
        onOpenFile={(next) => {
          editors.select("working");
          setSelection(next);
          setFileView(true);
        }}
        onOpenRevision={editors.openFile}
        onStage={changeProps.onStage}
        onDiscard={changeProps.onDiscard}
      >
        {children}
      </GitChangeFileMenu>
    );
  const statusBar = noRepository ? null : (
    <GitStatusBar branch={branch} status={status} />
  );
  const sidebar = (
    <ResizableSidebar
      storageKey="agent-hub:sidebar-width"
      label={t("git.sourceControl")}
      reserveWidth={360}
      hidden={sidebarVisibility?.resourcePanelVisible}
      onWidthChange={setSidebarWidth}
      className="git-sidebar workbench-sidebar-panel mr-1"
    >
      <header
        ref={setSidebarHeader}
        className="app-sidebar-header flex h-9 items-center gap-1 bg-bg-secondary pl-3 pr-2"
      >
        <h1
          className="mr-auto min-w-0 truncate text-xs font-semibold"
          title={t("git.sourceControl")}
        >
          {t("git.sourceControl")}
        </h1>
      </header>
      <aside
        ref={changesRef}
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-md bg-bg-secondary"
        aria-label={t("git.sourceControl")}
      >
        {noRepository ? (
          <GitNoRepository
            busy={busy || loading}
            error={actionError}
            onInitialize={() => {
              if (activeId)
                void runAction(
                  () => runProjectGitAction(activeId, root, "initialize"),
                  "initialize",
                );
            }}
          />
        ) : (
          <VerticalSplit
            storageKey="agent-hub:git-sidebar-split"
            label={t("git.resizePanels")}
            hint={t("git.resizePanelsHint")}
            bottomCollapsed={!historyExpanded}
            top={
              <>
                <GitCommitForm
                  key={`${scope}:commit`}
                  branch={branch}
                  busy={busy}
                  committing={actionType === "commit"}
                  sync={
                    status?.upstream &&
                    files.length === 0 &&
                    ((status.ahead ?? 0) > 0 || (status.behind ?? 0) > 0)
                      ? {
                          ahead: status.ahead ?? 0,
                          behind: status.behind ?? 0,
                          enabled:
                            !loading &&
                            !status.truncated &&
                            !!status.branch &&
                            status.state === "Clean",
                          onSync: syncChanges,
                        }
                      : undefined
                  }
                  toolbar={(formId, canCommit) =>
                    sidebarHeader &&
                    createPortal(
                      <GitSourceControlToolbar
                        width={sidebarWidth}
                        commitFormId={formId}
                        target={
                          activeId
                            ? { projectId: activeId, worktreePath: root }
                            : undefined
                        }
                        disabled={!status || loading || busy}
                        canSync={
                          !!status?.upstream &&
                          !!status.branch &&
                          status.state === "Clean" &&
                          !files.some((file) => file.conflicted)
                        }
                        canCommit={canCommit}
                        loading={loading || busy}
                        tree={tree}
                        history={historyExpanded}
                        graph={editors.active === "graph"}
                        onGraph={editors.openGraph}
                        onRemote={(action) => {
                          if (activeId)
                            void runAction(
                              () => runProjectGitAction(activeId, root, action),
                              action,
                            );
                        }}
                        branch={branch}
                        onBranch={(action, name) =>
                          activeId
                            ? runAction(
                                () =>
                                  runProjectGitAction(
                                    activeId,
                                    root,
                                    action,
                                    name,
                                  ),
                                action,
                              )
                            : Promise.resolve(false)
                        }
                        onRefresh={requestRefresh}
                        onTree={() => setTree((value) => !value)}
                        onHistory={() => setHistoryExpanded((value) => !value)}
                        canStage={
                          !status?.truncated && unstagedFiles.length > 0
                        }
                        canUnstage={
                          !status?.truncated && stagedFiles.length > 0
                        }
                        onStageAll={() =>
                          changeProps.onStage(
                            unstagedFiles.map((file) => file.path),
                            true,
                          )
                        }
                        onUnstageAll={() =>
                          changeProps.onStage(
                            stagedFiles.map((file) => file.path),
                            false,
                          )
                        }
                      />,
                      sidebarHeader,
                    )
                  }
                  enabled={
                    !!status &&
                    !loading &&
                    !status.truncated &&
                    stagedFiles.length > 0 &&
                    !files.some((file) => file.conflicted) &&
                    status.state === "Clean"
                  }
                  onCommit={(message) =>
                    activeId
                      ? runAction(
                          () => commitProjectGit(activeId, root, message),
                          "commit",
                        )
                      : Promise.resolve(false)
                  }
                />
                {loading && !status && (
                  <p role="status" className="px-3 pb-3 text-xs text-muted">
                    {t("common.loading")}
                  </p>
                )}
                {status && (
                  <div className="pb-4">
                    <GitFileMove
                      key={scope}
                      projectId={activeId}
                      worktreePath={root}
                      disabled={changeProps.busy}
                      runAction={runAction}
                    >
                      <GitChanges
                        {...changeProps}
                        staged
                        files={stagedFiles}
                        renderFile={renderChangeFile(true)}
                      />
                      <GitChanges
                        {...changeProps}
                        staged={false}
                        files={unstagedFiles}
                        renderFile={renderChangeFile(false)}
                      />
                    </GitFileMove>
                    {status.truncated && (
                      <p className="p-3 text-xs text-muted">
                        {t("git.truncated")}
                      </p>
                    )}
                  </div>
                )}
              </>
            }
            bottom={
              <GitHistory
                key={`${scope}:history`}
                status={status}
                loading={loading}
                expanded={historyExpanded}
                onExpandedChange={setHistoryExpanded}
                onRefresh={requestRefresh}
                target={
                  activeId
                    ? { projectId: activeId, worktreePath: root }
                    : undefined
                }
                selected={editors.files.find(
                  (file) => editors.fileId(file) === editors.active,
                )}
                onSelect={editors.openFile}
              />
            }
          />
        )}
      </aside>
    </ResizableSidebar>
  );
  return (
    <GitTagActionsProvider
      key={scope}
      target={
        activeId ? { projectId: activeId, worktreePath: root } : undefined
      }
      busy={busy || loading}
      openGraph={editors.revealGraph}
      refresh={requestRefresh}
      onRun={(operation) => runAction(operation, "tag")}
    >
      <GitDiscardDialog
        paths={discardTarget?.paths}
        error={actionError}
        onClose={() => setDiscardTarget(undefined)}
        onConfirm={async () => {
          if (!discardTarget) return false;
          const success = await runAction(() =>
            discardProjectGitChanges(
              discardTarget.projectId,
              discardTarget.root,
              discardTarget.paths,
            ),
          );
          if (!success) return false;
        }}
      />

      {sidebarVisibility?.statusContainer &&
        createPortal(statusBar, sidebarVisibility.statusContainer)}
      {sidebarVisibility?.sidebarContainer &&
        createPortal(sidebar, sidebarVisibility.sidebarContainer)}
      <div className="git-panel flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
        {!activeId ? (
          <>
            {!sidebarVisibility?.sidebarContainer && sidebar}
            {projectsLoading ? (
              <p role="status" className="p-8 text-sm text-muted">
                {t("common.loading")}
              </p>
            ) : appError ? (
              <p role="alert" className="p-8 text-sm text-danger">
                {appError}
              </p>
            ) : (
              <p className="p-8 text-sm text-muted">{t("git.noProjects")}</p>
            )}
          </>
        ) : (
          <>
            {!noRepository && gitError && (
              <GitErrorBanner
                message={gitError}
                retryDisabled={loading || busy}
                onRetry={() => {
                  setActionError(undefined);
                  requestRefresh();
                }}
              />
            )}
            <div className="git-workbench min-h-0 flex-1 overflow-hidden">
              {!sidebarVisibility?.sidebarContainer && sidebar}
              {!noRepository && (
                <section className="flex min-h-0 min-w-0 flex-1 flex-col">
                  <GitEditorWorkspace
                    target={{ projectId: activeId, worktreePath: root }}
                    editors={editors}
                    revision={revision}
                    files={files}
                    busy={busy || loading}
                    fetching={actionType === "fetch"}
                    onFetch={() => {
                      void runAction(
                        () => runProjectGitAction(activeId, root, "fetch"),
                        "fetch",
                      );
                    }}
                    onRefresh={requestRefresh}
                  >
                    {selection ? (
                      <GitFileEditor
                        activeId={activeId}
                        root={root}
                        selection={selection}
                        fileView={fileView}
                        diff={diff}
                        diffError={diffError}
                        files={files}
                        onFileViewChange={setFileView}
                        onClose={() => {
                          changesRef.current
                            ?.querySelector<HTMLButtonElement>(
                              'button[aria-current="true"]',
                            )
                            ?.focus();
                          setSelection(undefined);
                          setFileView(false);
                        }}
                      />
                    ) : null}
                  </GitEditorWorkspace>
                </section>
              )}
            </div>
            {!sidebarVisibility?.statusContainer && statusBar}
          </>
        )}
      </div>
    </GitTagActionsProvider>
  );
}
