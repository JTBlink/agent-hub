import { useTranslation } from "react-i18next";
import { useMatch, useNavigate } from "react-router-dom";
import { useApp } from "../../context/AppContext";
import type { Project } from "../../lib/tauri";
import { manualWorkspaceSelectionState } from "../../lib/worktreeApi";
import { toast } from "sonner";
import { ConfirmDialog } from "../ConfirmDialog";

/** Remove registration metadata only; the backend retains the checkout files. */
export function RemoveProjectDialog({
  project,
  onClose,
}: {
  project: Pick<Project, "id" | "name"> | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { unregisterProject } = useApp();
  const route = useMatch("/project/:id/*");
  const navigate = useNavigate();
  return (
    <ConfirmDialog
      open={project !== null}
      message={t("project.removeConfirm", { name: project?.name ?? "" })}
      onClose={onClose}
      onConfirm={async () => {
        if (!project) return;
        try {
          await unregisterProject(project.id);
          if (route?.params.id === project.id)
            navigate("/", {
              replace: true,
              state: manualWorkspaceSelectionState,
            });
          toast.success(t("project.removed"));
        } catch (error) {
          toast.error(String(error));
          return false;
        }
      }}
    />
  );
}
