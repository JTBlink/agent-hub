import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useApp } from "../context/AppContext";
import type { Project } from "../lib/tauri";
import {
  getProjectWorktrees,
  manualWorkspaceSelectionState,
} from "../lib/worktreeApi";
import { cacheProjectWorktrees } from "./useProjectWorktrees";

/** Revalidate a missing project before removing its registration. */
export function useMissingProjectRemoval() {
  const { t } = useTranslation();
  const { unregisterProject } = useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const [missing, setMissing] = useState<{
    project: Project;
    scope: string;
  } | null>(null);
  const [removalError, setRemovalError] = useState("");
  const revision = useRef(0);
  useEffect(() => {
    revision.current += 1;
    return () => {
      revision.current += 1;
    };
  }, [location.key]);
  const confirmRemoval = (project: Project) => {
    setRemovalError("");
    setMissing({ project, scope: location.key });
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
      if (stillMissing) await unregisterProject(missingProject.id);
      if (token === revision.current) {
        setMissing(null);
        navigate("/", { replace: true, state: manualWorkspaceSelectionState });
      }
    } catch {
      if (token === revision.current)
        setRemovalError(t("worktree.missingDirectory.removeFailed"));
      return false;
    }
  };
  return {
    confirmRemoval,
    missingProject,
    removalError,
    dismissMissingProject: () => setMissing(null),
    removeMissingProject,
  };
}
