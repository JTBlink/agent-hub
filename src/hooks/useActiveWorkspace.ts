import { useContext } from "react";
import { useLocation } from "react-router-dom";
import type { Project } from "../lib/tauri";
import { lastWorkspace } from "../lib/lastWorkspace";
import { awaitsWorkspaceSelection } from "../lib/worktreeApi";
import { WorkspaceFilesContext } from "./useWorkspaceFiles";

/** Git, search and navigation follow the checkout selected by the project workspace. */
export function useActiveWorkspace(projects: readonly Project[]) {
  const checkout = useContext(WorkspaceFilesContext)?.checkout;
  const location = useLocation();
  if (awaitsWorkspaceSelection(location))
    return { project: undefined, path: undefined };
  const selected = projects.find(
    (project) => project.id === checkout?.projectId,
  );
  if (selected) return { project: selected, path: checkout?.worktreePath };
  const previous = lastWorkspace(projects);
  return { project: previous?.project, path: previous?.path };
}
