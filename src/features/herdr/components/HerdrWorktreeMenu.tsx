import { useRef, useState, type ReactNode } from "react";
import {
  Copy,
  FolderOpen,
  GitBranch,
  Palette,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { toast } from "sonner";
import { homeDir } from "@tauri-apps/api/path";
import { relativeDirectoryPath } from "../../../lib/directoryPath";
import {
  revealWorktreeEntry,
  worktreeDirectoryName,
} from "../../../lib/worktreeApi";
import type { HerdrWorkspace } from "../lib/herdrControlApi";
import { useTranslation } from "react-i18next";
import { deleteHerdrWorktree } from "../lib/herdrControlApi";
import { getErrorMessage } from "../../../lib/error";
import {
  CardActionMenu,
  type CardMenuAction,
  type CardSubmenuAction,
} from "../../../components/CardActionMenu";
import { ConfirmDialog } from "../../../components/ConfirmDialog";

/** Checkout context actions reuse row navigation and require confirmation for deletion. */
export function HerdrWorktreeMenu({
  children,
  disabled,
  onOpen,
  target = "worktree",
  deletion,
  workspace,
  projectId,
  relativePath,
  spaceActions,
  worktreeActions = [],
  unavailable = false,
}: {
  children: ReactNode;
  disabled: boolean;
  onOpen: () => void;
  target?: "project" | "worktree";
  workspace: Pick<HerdrWorkspace, "label" | "directory" | "branch">;
  projectId?: string;
  relativePath?: string | null;
  spaceActions?: {
    rename?: () => void;
    color: Omit<CardSubmenuAction, "icon">;
    close: () => void;
  };
  worktreeActions?: CardMenuAction[];
  unavailable?: boolean;
  deletion?: {
    session: string;
    projectId: string;
    path: string;
    workspaceId?: string;
    disabled: boolean;
    onDeleted: () => void;
  };
}) {
  const { t } = useTranslation();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const row = useRef<HTMLDivElement>(null);
  const report = async (action: () => Promise<unknown>, copied = false) => {
    try {
      await action();
      if (copied) toast.success(t("herdr.copied"));
    } catch (cause) {
      toast.error(getErrorMessage(cause, t("common.error")));
    }
  };
  const copy = (text: string) => void report(() => writeText(text), true);
  const directory = workspace.directory;
  const copyRelative = () => {
    if (!relativePath) return;
    if (relativePath !== "." || !directory) return copy(relativePath);
    // A root relative to itself is always ".". Prefer the user's home for
    // projects there, otherwise use the name relative to the parent directory.
    void report(async () => {
      const home = await homeDir().catch(() => null);
      const path = relativeDirectoryPath(home, directory);
      if (path === ".") return writeText("~");
      if (path && !/^\.\.(?:[\\/]|$)/.test(path)) {
        return writeText((home?.startsWith("/") ? "~/" : "~\\") + path);
      }
      return writeText(worktreeDirectoryName(directory));
    }, true);
  };

  return (
    <>
      <div
        ref={row}
        className={
          spaceActions ? "group/space-row relative min-w-0" : undefined
        }
        role={unavailable ? "group" : undefined}
        aria-label={unavailable ? workspace.label : undefined}
        tabIndex={unavailable ? 0 : undefined}
      >
        {children}
        <CardActionMenu
          contextOnly={!spaceActions}
          contextTarget={row}
          disabled={disabled}
          className={spaceActions ? "absolute right-1 top-1.5" : undefined}
          triggerClassName={
            spaceActions
              ? "pointer-events-none bg-surface opacity-0 group-hover/space-row:pointer-events-auto group-hover/space-row:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100 aria-expanded:pointer-events-auto aria-expanded:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100"
              : undefined
          }
          label={t(
            spaceActions
              ? "herdr.spaceActions"
              : target === "project"
                ? "herdr.projectActions"
                : "herdr.worktreeActions",
            { name: workspace.label },
          )}
          actions={[
            ...(spaceActions?.rename
              ? [
                  {
                    key: "rename_space",
                    label: t("herdr.renameSpace"),
                    icon: <Pencil size={14} />,
                    onSelect: spaceActions.rename,
                  },
                ]
              : []),
            ...(spaceActions
              ? [{ ...spaceActions.color, icon: <Palette size={14} /> }]
              : []),
            ...worktreeActions,
            {
              key: "open",
              label: t(
                target === "project"
                  ? "herdr.openProject"
                  : "herdr.openWorktree",
              ),
              icon: <FolderOpen size={14} />,
              separatorBefore: !!spaceActions,
              disabled: unavailable,
              onSelect: onOpen,
            },
            {
              key: "reveal",
              label: t("fileTree.reveal"),
              icon: <FolderOpen size={14} />,
              disabled: unavailable || !projectId || !directory,
              onSelect: () => {
                if (projectId && directory)
                  void report(() =>
                    revealWorktreeEntry(projectId, directory, ""),
                  );
              },
            },
            {
              key: "copy_path",
              separatorBefore: true,
              label: t("common.copyPath"),
              icon: <Copy size={14} />,
              disabled: !directory,
              onSelect: () => {
                if (directory) copy(directory);
              },
            },
            {
              key: "copy_relative_path",
              label: t("fileTree.copyRelativePath"),
              icon: <Copy size={14} />,
              disabled: !relativePath,
              onSelect: copyRelative,
            },
            {
              key: "copy_name",
              label: t("herdr.copyName"),
              icon: <Copy size={14} />,
              onSelect: () => copy(workspace.label),
            },
            ...(workspace.branch
              ? [
                  {
                    key: "copy_branch",
                    label: t("git.copyBranchName"),
                    icon: <GitBranch size={14} />,
                    onSelect: () => {
                      if (workspace.branch) copy(workspace.branch);
                    },
                  },
                ]
              : []),
            ...(spaceActions
              ? [
                  {
                    key: "close_space",
                    label: t("herdr.closeSpace"),
                    icon: <X size={14} />,
                    danger: true,
                    separatorBefore: true,
                    onSelect: spaceActions.close,
                  },
                ]
              : []),
            ...(deletion
              ? [
                  {
                    key: "delete",
                    label: t("herdr.deleteWorktree"),
                    icon: <Trash2 size={14} />,
                    separatorBefore: true,
                    danger: true,
                    disabled: deletion.disabled || unavailable,
                    onSelect: () => {
                      setError("");
                      setConfirming(true);
                    },
                  },
                ]
              : []),
          ]}
        />
      </div>
      {deletion && (
        <ConfirmDialog
          open={confirming}
          title={t("herdr.deleteWorktree")}
          message={t("herdr.deleteWorktreeHelp", { path: deletion.path })}
          onClose={() => setConfirming(false)}
          onConfirm={async () => {
            try {
              await deleteHerdrWorktree(
                deletion.session,
                deletion.projectId,
                deletion.path,
                deletion.workspaceId,
              );
              deletion.onDeleted();
            } catch (cause) {
              setError(getErrorMessage(cause, t("common.error")));
              return false;
            }
          }}
        >
          {error && (
            <p role="alert" className="text-xs text-danger whitespace-pre-wrap">
              {error}
            </p>
          )}
        </ConfirmDialog>
      )}
    </>
  );
}
