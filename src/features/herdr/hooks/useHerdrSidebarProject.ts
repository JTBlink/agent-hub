import { useActiveWorkspace } from "../../../hooks/useActiveWorkspace";
import { useProjectWorktrees } from "../../../hooks/useProjectWorktrees";
import type { Project } from "../../../lib/tauri";
import { herdrDirectoryKey } from "../lib/herdrWorkspaces";

export function useHerdrSidebarProject(projects: Project[], active: boolean) {
  const workspace = useActiveWorkspace(projects);
  const projectFiles = useProjectWorktrees(
    active ? workspace.project?.id : undefined,
  );
  const selectedPath = workspace.path ?? workspace.project?.path;
  const unavailable =
    !!workspace.project &&
    (!!projectFiles.error ||
      (projectFiles.worktrees.length > 0 &&
        !projectFiles.worktrees.some(
          (tree) =>
            herdrDirectoryKey(tree.path) === herdrDirectoryKey(selectedPath) &&
            tree.available,
        )));
  return { workspace, projectFiles, selectedPath, unavailable };
}
