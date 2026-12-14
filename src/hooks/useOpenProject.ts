import { useCallback, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useApp } from "../context/AppContext";
import { getErrorMessage } from "../lib/error";
import { openProjectFolder } from "../lib/openProject";
import type { OpenedWorkspaceProject } from "../lib/tauri";
import { worktreeUrl } from "../lib/worktreeApi";

/** Show a registered directory the same way for the picker and CLI requests. */
export function useShowOpenedProject() {
  const { refreshProjects } = useApp();
  const navigate = useNavigate();
  return useCallback(
    async ({
      project,
      directory,
    }: Pick<OpenedWorkspaceProject, "project" | "directory">) => {
      await refreshProjects(project);
      navigate(worktreeUrl(project.id, directory));
    },
    [refreshProjects, navigate],
  );
}

/** Shared folder opening flow for the native menu and workspace entry points. */
export function useOpenProject() {
  const { t } = useTranslation();
  const showOpenedProject = useShowOpenedProject();
  const opening = useRef(false);
  const [isOpening, setIsOpening] = useState(false);

  const openProject = async () => {
    if (opening.current) return;
    opening.current = true;
    setIsOpening(true);
    try {
      const opened = await openProjectFolder();
      if (opened) await showOpenedProject(opened);
    } catch (error) {
      toast.error(getErrorMessage(error, t("common.requestFailed")));
    } finally {
      opening.current = false;
      setIsOpening(false);
    }
  };

  return { openProject, isOpening };
}
