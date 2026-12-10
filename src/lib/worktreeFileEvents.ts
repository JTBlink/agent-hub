const WORKTREE_FILE_SAVED = "worktree-file-saved";

export interface WorktreeFileScope {
  projectId: string;
  worktreePath?: string;
  relativePath?: string;
}

// A missing path means several files may have changed, for example after a checkout.
export function notifyWorktreeFileSaved(scope?: WorktreeFileScope) {
  window.dispatchEvent(new CustomEvent(WORKTREE_FILE_SAVED, { detail: scope }));
}

const normalize = (path: string) =>
  path.replace(/\\/g, "/").replace(/\/+$/, "");
const overlaps = (saved?: string, open?: string) =>
  saved === undefined ||
  open === undefined ||
  normalize(saved) === normalize(open);

export function listenForWorktreeFileSaved(
  refresh: () => void,
  scope?: WorktreeFileScope,
) {
  const onSaved = (event: Event) => {
    const saved: WorktreeFileScope | undefined =
      event instanceof CustomEvent ? event.detail : undefined;
    if (
      !scope ||
      !saved ||
      (saved.projectId === scope.projectId &&
        overlaps(saved.worktreePath, scope.worktreePath) &&
        overlaps(saved.relativePath, scope.relativePath))
    ) {
      refresh();
    }
  };
  window.addEventListener(WORKTREE_FILE_SAVED, onSaved);
  return () => window.removeEventListener(WORKTREE_FILE_SAVED, onSaved);
}
