import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  readIssuePrompts,
  saveIssuePrompt,
  type IssuePromptLocation,
  type IssuePromptSnapshot,
} from "../lib/taskBrowserApi";
import { getErrorMessage } from "../lib/error";
import type { IssueLaunchMode } from "../lib/taskPrompt";

export function useIssuePromptFile(
  enabled: boolean,
  mode: IssueLaunchMode,
  project?: { id: string; path: string },
) {
  const { t } = useTranslation();
  const fallback = t("common.error");
  const projectId = project?.id;
  const worktreePath = project?.path;
  const key = JSON.stringify([projectId, worktreePath]);
  const location: IssuePromptLocation = project
    ? { scope: "project", project_id: project.id, worktree_path: project.path }
    : { scope: "global" };
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    retry: number;
    snapshot?: IssuePromptSnapshot;
    error?: string;
  }>();
  const [write, setWrite] = useState<{
    key: string;
    pending: boolean;
    error?: string;
  }>();
  const pending = useRef(new Set<string>());

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void readIssuePrompts(
      projectId !== undefined && worktreePath !== undefined
        ? {
            scope: "project",
            project_id: projectId,
            worktree_path: worktreePath,
          }
        : { scope: "global" },
    ).then(
      (snapshot) => {
        if (active) setResult({ key, retry, snapshot });
      },
      (error: unknown) => {
        if (active)
          setResult({ key, retry, error: getErrorMessage(error, fallback) });
      },
    );
    return () => {
      active = false;
    };
  }, [enabled, fallback, key, projectId, retry, worktreePath]);

  const current =
    enabled && result?.key === key && result.retry === retry
      ? result
      : undefined;
  const snapshot = current?.snapshot;
  const writing = write?.key === key ? write : undefined;
  return {
    key: JSON.stringify([key, mode]),
    enabled,
    loading: enabled && !current,
    readError: current?.error,
    error: current?.error ?? writing?.error,
    saving: writing?.pending ?? false,
    value: snapshot?.templates[mode],
    reload() {
      setWrite(undefined);
      setRetry((value) => value + 1);
    },
    async save(template: string | null) {
      if (!snapshot || pending.current.has(key)) return false;
      pending.current.add(key);
      setWrite({ key, pending: true });
      try {
        const saved = await saveIssuePrompt(
          location,
          mode,
          snapshot.content,
          template,
        );
        setResult((previous) =>
          previous?.key === key && previous.retry === retry
            ? { key, retry, snapshot: saved }
            : previous,
        );
        setWrite((previous) => (previous?.key === key ? undefined : previous));
        return true;
      } catch (error) {
        setWrite((previous) =>
          previous?.key === key
            ? { key, pending: false, error: getErrorMessage(error, fallback) }
            : previous,
        );
        return false;
      } finally {
        pending.current.delete(key);
      }
    },
  };
}
