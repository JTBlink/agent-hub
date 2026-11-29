import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useApp } from "../context/AppContext";
import { removeProject, touchProjectVisited, type Project } from "../lib/tauri";
import {
  getProjectWorktrees,
  manualWorkspaceSelectionState,
  worktreeUrl,
} from "../lib/worktreeApi";
import { cacheProjectWorktrees } from "./useProjectWorktrees";

/** Validate a recent entry before opening it; unavailable records are removed only after confirmation. */
export function useRecentProject() {
  const { t } = useTranslation();
  const { refreshProjects } = useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const [missing, setMissing] = useState<{
    project: Project;
    scope: string;
  } | null>(null);
  const [removalError, setRemovalError] = useState("");
  const [checking, setChecking] = useState(false);
  const revision = useRef(0);
  const pending = useRef(false);
  useEffect(() => {
    revision.current += 1;
    return () => {
      revision.current += 1;
    };
  }, [location.key]);
  const enter = (project: Project) => {
    navigate(worktreeUrl(project.id, project.path));
    void touchProjectVisited(project.id).catch(() => {});
  };
  const openRecent = async (project: Project) => {
    if (pending.current) return;
    pending.current = true;
    setChecking(true);
    const token = revision.current;
    try {
      const worktrees = await getProjectWorktrees(project.id);
      if (token !== revision.current) return;
      if (!worktrees.length) throw new Error("unavailable");
      cacheProjectWorktrees(project.id, worktrees);
      if (worktrees.every((tree) => !tree.available)) {
        setRemovalError("");
        setMissing({ project, scope: location.key });
      } else enter(project);
    } catch {
      if (token === revision.current)
        toast.error(t("worktree.missingDirectory.accessDescription"));
    } finally {
      pending.current = false;
      setChecking(false);
    }
  };
  const missingProject =
    missing?.scope === location.key ? missing.project : null;
  const removeMissingProject = async () => {
    if (!missingProject) return;
    const token = revision.current;
    setRemovalError("");
    try {
      // A folder restored while the confirmation was open is usable again.
      const worktrees = await getProjectWorktrees(missingProject.id);
      if (token !== revision.current) return;
      if (!worktrees.length) throw new Error("unavailable");
      cacheProjectWorktrees(missingProject.id, worktrees);
      const stillMissing = worktrees.every((tree) => !tree.available);
      if (stillMissing) await removeProject(missingProject.id);
      if (token === revision.current) {
        setMissing(null);
        navigate("/", { replace: true, state: manualWorkspaceSelectionState });
      }
      if (stillMissing) await refreshProjects();
    } catch {
      if (token === revision.current)
        setRemovalError(t("worktree.missingDirectory.removeFailed"));
      return false;
    }
  };
  return {
    openRecent,
    missingProject,
    removalError,
    checking,
    dismissMissingProject: () => setMissing(null),
    removeMissingProject,
  };
}
