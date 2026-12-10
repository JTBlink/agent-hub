import { useEffect, useState } from "react";
import { getErrorMessage } from "../lib/error";
import {
  readProjectShortcuts,
  saveProjectShortcuts,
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
  const [result, setResult] = useState<{
    key: string;
    revision: number;
    globalRevision?: string;
    snapshot?: ProjectShortcuts;
    error?: string;
  }>();
  const enabled = !!projectId && !!path;
  const current =
    result?.key === key &&
    result.revision === revision &&
    result.globalRevision === globalRevision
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
    void readProjectShortcuts({
      project_id: projectId,
      worktree_path: path,
    }).then(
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
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
      window.removeEventListener("project-git-changed", refresh);
    };
  }, [globalRevision, key, path, projectId, revision]);

  return {
    key,
    enabled,
    loading: enabled && !current,
    error: current?.error,
    snapshot,
    reload,
    async save(changes: ToolbarEntry[], expected: string) {
      if (!projectId || !path) return;
      await saveProjectShortcuts(
        { project_id: projectId, worktree_path: path },
        expected,
        changes,
      );
      reload();
    },
  };
}
