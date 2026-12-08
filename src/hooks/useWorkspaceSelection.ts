import { useContext } from "react";
import { useLocation, useMatch } from "react-router-dom";
import { touchProjectVisited, type Project } from "../lib/tauri";
import { invalidateProjectGitStatus } from "../lib/projectGitStatus";
import { worktreeDirectoryName } from "../lib/worktreeApi";
import { useActiveWorkspace } from "./useActiveWorkspace";
import { useNavigateWorkspace } from "./useNavigateWorkspace";
import { useProjectWorktrees } from "./useProjectWorktrees";
import { WorkspaceFilesContext } from "./useWorkspaceFiles";
import { useHerdrWorkspaceSelection } from "@app/herdr";

function checkoutLabel(project: Project, path: string) {
  const directory = worktreeDirectoryName(path);
  return directory === project.name
    ? project.name
    : `${project.name} · ${directory}`;
}

/** Project and directory selection share routing; branch changes keep the directory. */
export function useWorkspaceSelection(
  projects: readonly Project[],
  { keepSourceControl = false } = {},
) {
  const route = useMatch("/project/:id/*");
  const { pathname, search } = useLocation();
  const navigateWorkspace = useNavigateWorkspace();
  const followSelection = useHerdrWorkspaceSelection();
  const workspace = useContext(WorkspaceFilesContext);
  const active = useActiveWorkspace(projects);
  const routeProject = projects.find(
    (project) => project.id === route?.params.id,
  );
  const project = routeProject ?? active.project;
  const explicitPath = routeProject
    ? new URLSearchParams(search).get("worktree")
    : null;
  const requested = routeProject
    ? (explicitPath ?? routeProject.path)
    : (active.path ?? project?.path);
  const snapshot = useProjectWorktrees(project?.id);
  const current =
    snapshot.worktrees.find((item) => item.path === requested) ??
    (!explicitPath && requested === project?.path
      ? snapshot.worktrees.find((item) => item.is_main)
      : undefined);
  const path = current?.path ?? requested;
  const value = project && path ? JSON.stringify([project.id, path]) : "";
  const options = projects.flatMap((item) => {
    const worktrees = item.id === project?.id ? snapshot.worktrees : [];
    if (!worktrees.length)
      return [
        {
          value: JSON.stringify([item.id, item.path]),
          label: item.name,
          disabled: false,
          projectId: item.id,
          worktreePath: item.path,
        },
      ];
    return worktrees.map((worktree) => ({
      value: JSON.stringify([item.id, worktree.path]),
      label: checkoutLabel(item, worktree.path),
      disabled: !worktree.available,
      projectId: item.id,
      worktreePath: worktree.path,
    }));
  });
  // Preserve an unavailable or still-loading route instead of displaying the main checkout.
  if (
    value &&
    project &&
    path &&
    !options.some((option) => option.value === value)
  )
    options.push({
      value,
      label: checkoutLabel(project, path),
      disabled: true,
      projectId: project.id,
      worktreePath: path,
    });
  const openWorktree = (projectId: string, worktreePath: string) => {
    invalidateProjectGitStatus(projectId, worktreePath);
    workspace?.setCheckout({ projectId, worktreePath });
    const followsHerdr = followSelection();
    if (
      keepSourceControl &&
      pathname === "/git" &&
      workspace &&
      !followsHerdr
    ) {
      void touchProjectVisited(projectId).catch(() => {});
      return;
    }
    navigateWorkspace(projectId, worktreePath, followsHerdr);
  };
  const select = (nextValue: string) => {
    const option = options.find(
      (item) => item.value === nextValue && !item.disabled,
    );
    if (option) openWorktree(option.projectId, option.worktreePath);
  };
  const selectedLabel =
    options.find((option) => option.value === value)?.label ??
    project?.name ??
    "";
  const branchLabel =
    current?.branch ??
    current?.head?.slice(0, 8) ??
    (path && path !== project?.path
      ? path.split(/[\\/]/).filter(Boolean).at(-1)
      : undefined);
  return {
    ...snapshot,
    project,
    current,
    path,
    value,
    options,
    select,
    openWorktree,
    worktreeOptions: options.filter(
      (option) => option.projectId === project?.id,
    ),
    selectedLabel,
    branchLabel,
  };
}
