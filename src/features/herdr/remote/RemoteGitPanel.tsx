import { lazy, Suspense, useEffect, useReducer, useState } from "react";
import { FileDiff, GitBranch, Minus, Plus, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AppDialog } from "../../../components/AppDialog";
import { getErrorMessage } from "../../../lib/error";
import { worktreeDirectoryName } from "../../../lib/worktreeApi";
import {
  remoteGit,
  type RemoteGitStatus,
  type ResourceTarget,
} from "./resourcesApi";

const Diff = lazy(() =>
  import("../../../components/git/GitDiffViewer").then(({ GitDiffViewer }) => ({
    default: GitDiffViewer,
  })),
);

export function RemoteGitPanel({
  target,
  onOpenWorktree,
}: {
  target: ResourceTarget;
  onOpenWorktree: (directory: string) => void;
}) {
  const { t } = useTranslation();
  const [data, setData] = useState<RemoteGitStatus>();
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const [commit, setCommit] = useState("");
  const [patch, setPatch] = useState<{
    path: string;
    patch: string;
    staged: boolean;
  }>();
  const [revision, refresh] = useReducer((value: number) => value + 1, 0);
  const {
    session,
    space,
    machine: { id, name, session: remoteSession },
  } = target;
  useEffect(() => {
    let stale = false;
    void remoteGit(
      { session, space, machine: { id, name, session: remoteSession } },
      { action: "status" },
    ).then(
      (value) => {
        if (!stale) setData(value);
      },
      (error) => {
        if (!stale) {
          setFailure(getErrorMessage(error, String(error)));
          setData(undefined);
        }
      },
    );
    return () => {
      stale = true;
    };
  }, [id, name, remoteSession, session, space, revision]);

  async function act(operation: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setFailure("");
    try {
      await operation();
    } catch (error) {
      setFailure(getErrorMessage(error, t("common.error")));
    } finally {
      setBusy(false);
    }
  }
  const update = (path: string, mutation: "stage" | "unstage") =>
    act(async () => {
      await remoteGit(target, { path, action: mutation });
      refresh();
    });
  return (
    <>
      <div className="flex min-h-8 shrink-0 items-center gap-1 border-b border-border-subtle px-2 text-xs">
        <GitBranch size={14} className="shrink-0 text-muted" />
        <span className="min-w-0 flex-1 truncate" title={data?.branch}>
          {data?.branch || "Git"}
        </span>
        <button
          type="button"
          className="app-button-ghost p-1"
          aria-label={t("common.retry")}
          disabled={busy}
          onClick={() => {
            setFailure("");
            refresh();
          }}
        >
          <RefreshCw size={14} />
        </button>
      </div>
      {failure && (
        <p role="alert" className="break-words p-2 text-xs text-danger">
          {failure}
        </p>
      )}
      {!data && !failure && (
        <p role="status" className="p-2 text-xs text-muted">
          {t("common.loading")}
        </p>
      )}
      {data && (
        <div className="min-h-0 flex-1 overflow-y-auto p-2 text-xs">
          <h3 className="mb-1 font-medium text-muted">
            {t("herdr.remote.gitChanges")}
          </h3>
          {data.truncated && (
            <p className="text-muted">{t("herdr.remote.listLimit")}</p>
          )}
          {!data.files.length && (
            <p className="px-1 py-2 text-muted">{t("herdr.remote.gitClean")}</p>
          )}
          <ul className="mb-3">
            {data.files.map((file) => (
              <li
                key={file.path}
                className="flex items-center gap-1 rounded hover:bg-surface-hover"
              >
                <button
                  type="button"
                  className="app-button-ghost flex min-w-0 flex-1 items-center gap-1.5 px-1 py-1 text-left"
                  title={file.path}
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      const staged = file.staged && !file.unstaged;
                      const patch = await remoteGit(target, {
                        action: "diff",
                        path: file.path,
                        staged,
                      });
                      setPatch({ path: file.path, patch, staged });
                    })
                  }
                >
                  <FileDiff size={13} className="shrink-0 text-muted" />
                  <span className="truncate">{file.path}</span>
                </button>
                {file.staged && (
                  <button
                    type="button"
                    className="app-button-ghost p-1"
                    title={t("herdr.remote.unstage")}
                    aria-label={`${t("herdr.remote.unstage")} ${file.path}`}
                    disabled={busy}
                    onClick={() => void update(file.path, "unstage")}
                  >
                    <Minus size={13} />
                  </button>
                )}
                {file.unstaged && (
                  <button
                    type="button"
                    className="app-button-ghost p-1"
                    title={t("herdr.remote.stage")}
                    aria-label={`${t("herdr.remote.stage")} ${file.path}`}
                    disabled={busy}
                    onClick={() => void update(file.path, "stage")}
                  >
                    <Plus size={13} />
                  </button>
                )}
              </li>
            ))}
          </ul>
          {data.files.some((file) => file.staged) && (
            <form
              className="mb-3 flex flex-col gap-1"
              onSubmit={(event) => {
                event.preventDefault();
                if (!commit.trim()) return;
                void act(async () => {
                  await remoteGit(target, {
                    action: "commit",
                    message: commit,
                  });
                  setCommit("");
                  refresh();
                });
              }}
            >
              <textarea
                className="app-input min-h-16"
                maxLength={8192}
                value={commit}
                onChange={(event) => setCommit(event.target.value)}
                aria-label={t("herdr.remote.commitMessage")}
                placeholder={t("herdr.remote.commitMessage")}
              />
              <button
                type="submit"
                className="app-button-primary self-end px-2 py-1"
                disabled={busy || !commit.trim()}
              >
                {t("herdr.remote.commitStaged")}
              </button>
            </form>
          )}
          <h3 className="mb-1 border-t border-border-subtle pt-2 font-medium text-muted">
            {t("herdr.remote.worktrees")}
          </h3>
          <ul>
            {data.worktrees.map((tree) => (
              <li key={tree.path}>
                <button
                  type="button"
                  className="app-button-ghost flex w-full items-center gap-1.5 px-1 py-1.5 text-left"
                  title={tree.path}
                  disabled={!tree.available}
                  onClick={() => onOpenWorktree(tree.path)}
                >
                  <GitBranch size={13} className="shrink-0 text-muted" />
                  <span className="min-w-0 flex-1 truncate">
                    {worktreeDirectoryName(tree.path)}
                  </span>
                  {tree.branch && (
                    <span className="max-w-[45%] truncate text-muted">
                      {tree.branch}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {patch && (
        <AppDialog
          title={patch.path}
          className="max-w-5xl"
          onClose={() => setPatch(undefined)}
        >
          <div className="flex h-[min(48vh,32rem)] min-h-0 flex-col">
            {patch.patch ? (
              <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
                <Diff {...patch} />
              </Suspense>
            ) : (
              <p className="text-sm text-muted">{t("herdr.remote.noPatch")}</p>
            )}
          </div>
        </AppDialog>
      )}
    </>
  );
}
