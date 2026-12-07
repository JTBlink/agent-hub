import {
  Download,
  GitGraph,
  GitMerge,
  GitPullRequest,
  Plus,
  Minus,
} from "lucide-react";
import "@vscode/codicons/dist/codicon.css";
import { useTranslation } from "react-i18next";
import { CardActionMenu } from "../CardActionMenu";
import type { GitRemoteAction } from "../../lib/gitApi";
import { cn } from "../../utils";
import { useGitRemoteCopyActions } from "./useGitRemoteCopyActions";
import { GitBranchMenu } from "./GitBranchMenu";

export function GitSourceControlToolbar({
  width,
  commitFormId,
  target,
  disabled,
  canSync,
  canCommit,
  loading,
  tree,
  history,
  graph,
  onGraph,
  onRemote,
  branch,
  onBranch,
  onRefresh,
  onTree,
  onHistory,
  onStageAll,
  onUnstageAll,
  canStage,
  canUnstage,
}: {
  width: number;
  commitFormId: string;
  target?: { projectId: string; worktreePath?: string };
  disabled: boolean;
  canSync: boolean;
  canCommit: boolean;
  loading: boolean;
  tree: boolean;
  history: boolean;
  graph: boolean;
  onGraph: () => void;
  onRemote: (action: GitRemoteAction) => void;
  branch: string;
  onBranch: (
    action: "switch_branch" | "create_branch",
    name: string,
  ) => Promise<boolean>;
  onRefresh: () => void;
  onTree: () => void;
  onHistory: () => void;
  onStageAll: () => void;
  onUnstageAll: () => void;
  canStage: boolean;
  canUnstage: boolean;
}) {
  const { t } = useTranslation();
  const remoteCopies = useGitRemoteCopyActions(target);
  const actions = [
    {
      key: "pull",
      icon: "repo-pull",
      onClick: () => onRemote("pull"),
      disabled: disabled || !canSync,
      minWidth: 328,
    },
    {
      key: "push",
      icon: "repo-push",
      onClick: () => onRemote("push"),
      disabled: disabled || !canSync,
      minWidth: 328,
    },
    { key: "branches", icon: "source-control", disabled },
    { key: "commit", icon: "check", disabled: !canCommit, minWidth: 328 },
    {
      key: "history",
      icon: "history",
      onClick: onHistory,
      pressed: history,
      minWidth: 208,
    },
    {
      key: "layout",
      icon: tree ? "list-tree" : "list-flat",
      onClick: onTree,
      pressed: tree,
      minWidth: 208,
    },
    {
      key: "graph",
      icon: GitGraph,
      onClick: onGraph,
      pressed: graph,
      disabled,
      minWidth: 232,
    },
    {
      key: "refresh",
      icon: "refresh",
      onClick: onRefresh,
      disabled,
      spin: loading,
    },
  ].map(({ icon: Icon, spin, ...action }) => ({
    ...action,
    label: t(
      action.key === "graph" ? "git.graph.open" : `git.actions.${action.key}`,
    ),
    icon:
      typeof Icon === "string" ? (
        <span
          aria-hidden="true"
          className={cn(`codicon codicon-${Icon}`, spin && "animate-spin")}
          style={{ fontSize: 14, lineHeight: 1 }}
        />
      ) : (
        <Icon size={14} aria-hidden="true" />
      ),
  }));
  const visible = actions.filter((action) => (action.minWidth ?? 0) <= width);
  const overflow = actions.flatMap(
    ({ key, label, icon, minWidth, onClick, disabled, pressed }) =>
      minWidth && minWidth > width && onClick
        ? [{ key, label, icon, disabled, checked: pressed, onSelect: onClick }]
        : [],
  );
  return (
    <div
      role="group"
      aria-label={t("git.actions.label")}
      className="git-source-control-actions flex shrink-0 items-center"
    >
      {visible.map(
        ({ key, label, icon, onClick, disabled: inactive, pressed }) =>
          key === "branches" ? (
            target && (
              <GitBranchMenu
                key={key}
                projectId={target.projectId}
                worktreePath={target.worktreePath}
                current={branch}
                label={label}
                disabled={inactive}
                triggerIcon={icon}
                triggerClassName="app-button-ghost h-6 w-6 p-0"
                onRun={onBranch}
              />
            )
          ) : (
            <button
              key={key}
              type={key === "commit" ? "submit" : "button"}
              form={key === "commit" ? commitFormId : undefined}
              aria-label={label}
              title={label}
              aria-pressed={pressed}
              disabled={inactive}
              onClick={onClick}
              className={cn(
                "app-button-ghost h-6 w-6 shrink-0 p-0",
                pressed && "bg-surface-active text-accent-light",
              )}
            >
              {icon}
            </button>
          ),
      )}
      <CardActionMenu
        label={t("git.actions.more")}
        triggerClassName="h-6 w-6"
        onOpenChange={remoteCopies.onOpenChange}
        actions={[
          ...overflow,
          ...remoteCopies.actions,
          {
            key: "fetch",
            label: t("git.actions.fetch"),
            icon: <Download size={14} />,
            disabled,
            onSelect: () => onRemote("fetch"),
          },
          {
            key: "pull_merge",
            label: t("git.actions.pullMerge"),
            icon: <GitMerge size={14} />,
            disabled: disabled || !canSync,
            onSelect: () => onRemote("pull_merge"),
          },
          {
            key: "pull_rebase",
            label: t("git.actions.pullRebase"),
            icon: <GitPullRequest size={14} />,
            disabled: disabled || !canSync,
            onSelect: () => onRemote("pull_rebase"),
          },
          {
            key: "stage",
            label: t("git.stageAll"),
            icon: <Plus size={14} />,
            disabled: disabled || !canStage,
            onSelect: onStageAll,
          },
          {
            key: "unstage",
            label: t("git.unstageAll"),
            icon: <Minus size={14} />,
            disabled: disabled || !canUnstage,
            onSelect: onUnstageAll,
          },
        ]}
      />
    </div>
  );
}
