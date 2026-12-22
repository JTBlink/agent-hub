import { useEffect, useState } from "react";
import { getErrorMessage } from "../lib/error";
import {
  listenForWorktreeFileSaved,
  notifyWorktreeFileSaved,
} from "../lib/worktreeFileEvents";
import {
  projectShortcutFileScope,
  readProjectShortcuts,
  readToolbarWithRetry,
  saveProjectShortcuts,
  watchProjectShortcuts,
  type ProjectShortcuts,
  type ToolbarEntry,
} from "../lib/terminalToolbar";

export function useProjectShortcuts(
  projectId?: string,
  path?: string,
  globalRevision?: string,
) {
  const key = JSON.stringify([projectId, path]);
  const [revision, setRevision] = useState(0);
  const [watchRevision, setWatchRevision] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    revision: number;
    globalRevision?: string;
    snapshot?: ProjectShortcuts;
    error?: string;
  }>();
  const enabled = !!projectId && !!path;
  const current =
    result?.key === key && result.globalRevision === globalRevision
      ? result
      : undefined;
  const snapshot = current?.snapshot;
  const reload = () => setRevision((value) => value + 1);

  useEffect(() => {
    if (!projectId || !path) return;
    let active = true;
    const refresh = () => {
      setRevision((value) => value + 1);
    };
    void readToolbarWithRetry(
      () =>
        readProjectShortcuts({
          project_id: projectId,
          worktree_path: path,
        }),
      () => active,
    ).then(
      (value) => {
        if (active)
          setResult({ key, revision, globalRevision, snapshot: value });
      },
      (reason: unknown) => {
        if (active)
          setResult({
            key,
            revision,
            globalRevision,
            error: getErrorMessage(reason, String(reason)),
          });
      },
    );
    window.addEventListener("focus", refresh);
    window.addEventListener("project-git-changed", refresh);
    const stopListening = listenForWorktreeFileSaved(
      refresh,
      projectShortcutFileScope(projectId, path),
    );
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
      window.removeEventListener("project-git-changed", refresh);
      stopListening();
    };
  }, [globalRevision, key, path, projectId, revision]);

  useEffect(() => {
    if (!projectId || !path) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let watchDirectoryAgain = false;
    const watching = watchProjectShortcuts(
      { project_id: projectId, worktree_path: path },
      (directoryChanged) => {
        if (!active) return;
        watchDirectoryAgain ||= directoryChanged;
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (watchDirectoryAgain) setWatchRevision((value) => value + 1);
          notifyWorktreeFileSaved(projectShortcutFileScope(projectId, path));
        }, 80);
      },
    ).catch(() => undefined);
    void watching.then((watch) => {
      // Close the gap between the initial read and native watcher registration.
      if (active && watch) setRevision((value) => value + 1);
    });
    return () => {
      active = false;
      clearTimeout(timer);
      void watching.then((watch) => watch?.close()).catch(() => undefined);
    };
  }, [path, projectId, watchRevision]);

  return {
    key,
    enabled,
    loading: enabled && current?.revision !== revision,
    error: current?.error,
    snapshot,
    reload,
    async readCurrent() {
      if (projectId && path)
        return readProjectShortcuts({
          project_id: projectId,
          worktree_path: path,
        });
    },
    async save(changes: ToolbarEntry[], expected: string) {
      if (!projectId || !path) return;
      const saved = await saveProjectShortcuts(
        { project_id: projectId, worktree_path: path },
        expected,
        changes,
      );
      if (saved) setResult({ key, revision, globalRevision, snapshot: saved });
    },
  };
}
