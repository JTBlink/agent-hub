import { useId } from "react";
import { useTranslation } from "react-i18next";
import { worktreeLabel, type ProjectWorktree } from "../../lib/worktreeApi";
import { ThemedSelect } from "../ThemedSelect";

export function TaskWorktreeOptions({
  worktrees,
  sourcePath,
  source,
  loading,
  locked,
  creationAllowed,
  createNew,
  branch,
  autoCleanup,
  onSourceChange,
  onCreateChange,
}: {
  worktrees: readonly ProjectWorktree[];
  sourcePath: string;
  source?: ProjectWorktree;
  loading: boolean;
  locked: boolean;
  creationAllowed: boolean;
  createNew: boolean;
  branch: string;
  autoCleanup: boolean;
  onSourceChange: (path: string) => void;
  onCreateChange: (createNew: boolean) => void;
}) {
  const { t } = useTranslation();
  const cleanupHintId = useId();
  return (
    <>
      <label className="block space-y-1">
        <span>{t("tasks.launch.source")}</span>
        <ThemedSelect
          aria-label={t("tasks.launch.source")}
          value={sourcePath || source?.path || ""}
          disabled={locked || loading}
          className="w-full"
          onChange={(event) => onSourceChange(event.target.value)}
        >
          {sourcePath && !source && (
            <option value={sourcePath} disabled>
              {sourcePath} · {t("tasks.launch.unavailable")}
            </option>
          )}
          {worktrees.map((tree) => (
            <option
              key={tree.path}
              value={tree.path}
              disabled={!tree.available}
            >
              {worktreeLabel(tree)}
            </option>
          ))}
        </ThemedSelect>
      </label>
      <label className="flex items-center gap-2 text-xs">
        <input
          type="checkbox"
          checked={createNew}
          disabled={!creationAllowed || locked || !source?.head}
          aria-describedby={autoCleanup ? cleanupHintId : undefined}
          onChange={(event) => onCreateChange(event.target.checked)}
        />
        {t("tasks.launch.newWorktree")}
        {createNew && (
          <span className="ml-auto min-w-0 break-all font-mono text-muted">
            {branch}
          </span>
        )}
      </label>
      {autoCleanup && (
        <p id={cleanupHintId} className="text-xs text-muted">
          {t("tasks.launch.issueWorktreeCleanupHint")}
        </p>
      )}
    </>
  );
}
