import { useContext, useRef, useState, type ReactNode } from "react";
import {
  Copy,
  ClipboardPaste,
  FilePlus2,
  FolderPlus,
  FolderOpen,
  Pencil,
  Trash2,
  FileCode2,
  RefreshCw,
  Globe,
  Terminal,
  History,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { worktreeUrl } from "../../lib/worktreeApi";
import type { GitFileHistoryRequest } from "../../lib/gitApi";
import { isRunnableScript } from "../../lib/worktreeScripts";
import { useTranslation } from "react-i18next";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { toast } from "sonner";
import { CardActionMenu, type CardAction } from "../CardActionMenu";
import { ConfirmDialog } from "../ConfirmDialog";
import { GitBrowserDialog } from "../GitBrowserDialog";
import {
  modifyWorktreeEntry,
  pasteWorktreeFiles,
  revealWorktreeEntry,
  type WorktreeFileAction,
} from "../../lib/worktreeApi";
import { WorkspaceFilesContext } from "../../hooks/useWorkspaceFiles";
import { hasPendingWorktreeDocument } from "../../hooks/useWorktreeDocument";
import { canPreviewDocument } from "../../features/preview/shared/projectPreview";
import { useWorktreeBrowserPreview } from "../../hooks/useWorktreeBrowserPreview";
import { getErrorMessage } from "../../lib/error";
import {
  canDeleteWorktreeEntry,
  isGitMetadataPath,
} from "../../lib/directoryPath";

export interface WorktreeContextEntry {
  path: string;
  directory: boolean;
}

export interface WorktreeEntryChange {
  kind: MenuFileAction;
  path: string;
  nextPath: string;
}

type MenuFileAction = Exclude<WorktreeFileAction["kind"], "move">;

function isEditable(target: EventTarget) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.closest("input, textarea"))
  );
}

export function WorktreeEntryMenu({
  projectId,
  worktreePath,
  path,
  directory,
  symlink = false,
  onSelect,
  onChanged,
  onRefresh,
  onCreated,
  resolveContextEntries,
  children,
}: {
  projectId: string;
  worktreePath: string;
  path: string;
  directory: boolean;
  symlink?: boolean;
  onSelect: (path: string) => void;
  onChanged: (change: WorktreeEntryChange) => void;
  onRefresh: () => void;
  onCreated?: () => void;
  resolveContextEntries?: (
    path: string,
    directory: boolean,
  ) => WorktreeContextEntry[];
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const workspaceFiles = useContext(WorkspaceFilesContext);
  const target = useRef<HTMLDivElement>(null);
  const [operation, setOperation] = useState<MenuFileAction>();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const [contextEntries, setContextEntries] = useState<WorktreeContextEntry[]>(
    [],
  );
  const [deleteEntries, setDeleteEntries] = useState<WorktreeContextEntry[]>(
    [],
  );
  const targets =
    resolveContextEntries && contextEntries.length
      ? contextEntries
      : [{ path, directory }];
  const multiple = targets.length > 1;
  const readOnly = isGitMetadataPath(path);
  const mutationsDisabled = symlink || readOnly;
  const browserPreview = useWorktreeBrowserPreview(
    projectId,
    worktreePath,
    path,
  );
  const folder = directory ? path : path.split("/").slice(0, -1).join("/");
  const paste = async () => {
    if (pending.current || mutationsDisabled || operation) return;
    pending.current = true;
    setBusy(true);
    try {
      await pasteWorktreeFiles(projectId, worktreePath, folder);
      onCreated?.();
      toast.success(t("fileTree.completed"));
    } catch (cause) {
      toast.error(getErrorMessage(cause, t("common.error")));
    } finally {
      // Refresh even after a partial publish or a collision with an external writer.
      onRefresh();
      pending.current = false;
      setBusy(false);
    }
  };
  const begin = (kind: MenuFileAction) => {
    setName(kind === "rename" ? (path.split("/").at(-1) ?? "") : "");
    setError("");
    if (kind === "delete")
      setDeleteEntries(
        targets.filter(
          (entry) =>
            !targets.some(
              (parent) =>
                parent.directory &&
                parent.path !== entry.path &&
                entry.path.startsWith(`${parent.path}/`),
            ),
        ),
      );
    setOperation(kind);
  };
  const report = async (action: () => Promise<unknown>, copied = false) => {
    try {
      await action();
      if (copied) toast.success(t("fileTree.copied"));
    } catch (cause) {
      toast.error(getErrorMessage(cause, t("common.error")));
    }
  };
  const submitDelete = async (): Promise<void | false> => {
    if (pending.current) return false;
    if (
      deleteEntries.some((entry) =>
        hasPendingWorktreeDocument(projectId, worktreePath, entry.path),
      )
    ) {
      setError(t("fileTree.saveFirst"));
      return false;
    }
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      for (const entry of deleteEntries) {
        const nextPath = await modifyWorktreeEntry(
          projectId,
          worktreePath,
          entry.path,
          { kind: "delete" },
        );
        setDeleteEntries((remaining) =>
          remaining.filter((item) => item.path !== entry.path),
        );
        onChanged({ kind: "delete", path: entry.path, nextPath });
      }
      toast.success(t("fileTree.completed"));
      setOperation(undefined);
    } catch (cause) {
      const message = getErrorMessage(cause, t("common.error"));
      setError(message);
      toast.error(message);
      return false;
    } finally {
      onRefresh();
      pending.current = false;
      setBusy(false);
    }
  };
  const submit = async (): Promise<void | false> => {
    if (!operation || pending.current) return false;
    if (operation === "delete") return submitDelete();
    const mutationPath =
      operation === "new_file" || operation === "new_directory" ? folder : path;
    if (
      operation === "rename" &&
      hasPendingWorktreeDocument(projectId, worktreePath, path)
    ) {
      setError(t("fileTree.saveFirst"));
      return false;
    }
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const action: WorktreeFileAction = { kind: operation, name };
      const nextPath = await modifyWorktreeEntry(
        projectId,
        worktreePath,
        mutationPath,
        action,
      );
      onChanged({ kind: operation, path: mutationPath, nextPath });
      if (operation === "new_file") onSelect(nextPath);
      if (operation === "new_file" || operation === "new_directory")
        onCreated?.();
      onRefresh();
      toast.success(t("fileTree.completed"));
      setOperation(undefined);
      return;
    } catch (cause) {
      setError(getErrorMessage(cause, t("common.error")));
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  const actions: CardAction[] = [
    {
      key: "paste",
      label: t("fileTree.paste"),
      icon: <ClipboardPaste size={14} />,
      disabled: mutationsDisabled,
      onSelect: () => void paste(),
    },
    ...(!directory
      ? [
          {
            key: "open",
            label: t("fileTree.open"),
            icon: <FileCode2 size={14} />,
            disabled: symlink,
            onSelect: () => onSelect(path),
          },
        ]
      : []),
    ...(!readOnly && !directory && canPreviewDocument(path)
      ? [
          {
            key: "file_preview",
            label: t("fileTree.previewFileDirectly"),
            icon: <FileCode2 size={14} />,
            disabled: symlink,
            onSelect: () => void report(browserPreview.open),
          },
          ...(/\.html?$/i.test(path)
            ? [
                {
                  key: "browser_preview",
                  label: t("fileTree.previewWithDevServer"),
                  icon: <Globe size={14} />,
                  disabled: symlink,
                  onSelect: () => void report(browserPreview.openDevelopment),
                },
              ]
            : []),
        ]
      : []),
    ...(!readOnly && !directory && isRunnableScript(path)
      ? [
          {
            key: "run_script",
            label: t("fileTree.runInTerminal"),
            icon: <Terminal size={14} />,
            disabled: symlink,
            onSelect: () =>
              void report(async () => {
                if (hasPendingWorktreeDocument(projectId, worktreePath, path))
                  throw new Error(t("fileTree.saveFirst"));
                navigate(worktreeUrl(projectId, worktreePath), {
                  state: {
                    terminalScript: {
                      projectId,
                      worktreePath,
                      scriptPath: path,
                    },
                  },
                });
              }),
          },
        ]
      : []),
    {
      key: "new_file",
      label: t("fileTree.newFile"),
      icon: <FilePlus2 size={14} />,
      disabled: mutationsDisabled,
      onSelect: () => begin("new_file"),
    },
    {
      key: "new_directory",
      label: t("fileTree.newDirectory"),
      icon: <FolderPlus size={14} />,
      disabled: mutationsDisabled,
      onSelect: () => begin("new_directory"),
    },
    {
      key: "reveal",
      separatorBefore: true,
      label: t("fileTree.reveal"),
      icon: <FolderOpen size={14} />,
      disabled: mutationsDisabled,
      onSelect: () =>
        void report(() => revealWorktreeEntry(projectId, worktreePath, path)),
    },
    {
      key: "copy_path",
      separatorBefore: true,
      label: t("fileTree.copyPath"),
      icon: <Copy size={14} />,
      onSelect: () =>
        void report(
          () =>
            writeText(
              targets
                .map((entry) =>
                  entry.path
                    ? `${worktreePath.replace(/[\\/]+$/, "")}/${entry.path}`
                    : worktreePath,
                )
                .join("\n"),
            ),
          true,
        ),
    },
    {
      key: "copy_relative",
      label: t("fileTree.copyRelativePath"),
      icon: <Copy size={14} />,
      onSelect: () =>
        void report(
          () => writeText(targets.map((entry) => entry.path || ".").join("\n")),
          true,
        ),
    },
    {
      key: "refresh",
      label: t("worktree.refreshFiles"),
      icon: <RefreshCw size={14} />,
      onSelect: onRefresh,
    },
    ...(path
      ? [
          {
            key: "rename",
            separatorBefore: true,
            label: t("fileTree.rename"),
            icon: <Pencil size={14} />,
            disabled: mutationsDisabled,
            onSelect: () => begin("rename"),
          },
          {
            key: "delete",
            label: t("common.delete"),
            icon: <Trash2 size={14} />,
            danger: true,
            disabled:
              symlink ||
              targets.some(
                (entry) => !canDeleteWorktreeEntry(entry.path, entry.directory),
              ),
            onSelect: () => begin("delete"),
          },
        ]
      : []),
    ...(path && !readOnly
      ? [
          {
            key: "git_history",
            separatorBefore: true,
            label: t(
              directory
                ? "git.graph.directoryHistory"
                : "git.graph.fileHistory",
            ),
            icon: <History size={14} />,
            onSelect: () => {
              const gitFileHistory: GitFileHistoryRequest = {
                projectId,
                worktreePath,
                path,
              };
              workspaceFiles?.setCheckout({ projectId, worktreePath });
              navigate("/git", { state: { gitFileHistory } });
            },
          },
        ]
      : []),
  ];
  const title = t(
    operation === "rename"
      ? "fileTree.rename"
      : operation === "new_directory"
        ? "fileTree.newDirectory"
        : "fileTree.newFile",
  );
  return (
    <>
      <div
        ref={target}
        className={
          directory ? "[&:focus-within>button]:bg-surface-active" : undefined
        }
        onClickCapture={(event) => {
          // WebKit clears button focus during mousedown on macOS.
          if (event.target instanceof Element) {
            const button = event.target.closest("button");
            if (button && event.currentTarget.contains(button)) button.focus();
          }
        }}
        onPaste={(event) => {
          // The native Edit menu can paste without delivering a keydown.
          if (
            !(event.target instanceof Node) ||
            !event.currentTarget.contains(event.target) ||
            isEditable(event.target)
          )
            return;
          event.preventDefault();
          event.stopPropagation();
          void paste();
        }}
        onKeyDown={(event) => {
          if (
            (event.metaKey || event.ctrlKey) &&
            !event.altKey &&
            !event.shiftKey &&
            event.key.toLowerCase() === "v" &&
            !isEditable(event.target)
          ) {
            event.preventDefault();
            event.stopPropagation();
            void paste();
          }
        }}
      >
        {children}
        <CardActionMenu
          contextTarget={target}
          contextOnly
          actions={
            multiple
              ? actions.filter((action) =>
                  ["copy_path", "copy_relative", "refresh", "delete"].includes(
                    action.key,
                  ),
                )
              : actions
          }
          shouldOpenContextMenu={() => {
            setContextEntries(
              resolveContextEntries?.(path, directory) ?? [{ path, directory }],
            );
            return true;
          }}
          label={t("fileTree.actions")}
          disabled={busy || browserPreview.opening}
        />
      </div>
      {operation === "delete" ? (
        <ConfirmDialog
          open
          title={t("fileTree.deleteTitle")}
          message={t("fileTree.deleteMessage", {
            path: deleteEntries.map((entry) => entry.path).join(", "),
          })}
          details={
            deleteEntries.length > 1
              ? deleteEntries.map((entry) => entry.path)
              : undefined
          }
          onClose={() => setOperation(undefined)}
          onConfirm={submit}
        >
          {error && (
            <p role="alert" className="break-words text-sm text-danger">
              {error}
            </p>
          )}
        </ConfirmDialog>
      ) : (
        operation && (
          <GitBrowserDialog
            title={title}
            busy={busy}
            onClose={() => setOperation(undefined)}
          >
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              <p className="break-all text-xs text-muted">
                {operation === "rename" ? path : folder || "."}
              </p>
              <label className="block space-y-1 text-sm text-secondary">
                <span>{t("fileTree.name")}</span>
                <input
                  data-initial-focus
                  required
                  value={name}
                  disabled={busy || browserPreview.opening}
                  className="app-input w-full"
                  onFocus={(event) => event.currentTarget.select()}
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              {error && (
                <p role="alert" className="break-words text-sm text-danger">
                  {error}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={busy || browserPreview.opening}
                  onClick={() => setOperation(undefined)}
                  className="app-button-secondary px-3 py-1.5"
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="submit"
                  disabled={busy || !name.trim()}
                  className="app-button-primary px-3 py-1.5"
                >
                  {busy ? t("common.loading") : t("common.confirm")}
                </button>
              </div>
            </form>
          </GitBrowserDialog>
        )
      )}
    </>
  );
}
