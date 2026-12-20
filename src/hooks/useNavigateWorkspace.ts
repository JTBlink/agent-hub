import type { HerdrOpenedWorkspace } from "../integrations/herdr/contracts";
import type { TerminalTaskContext } from "../lib/taskContext";
import { useNavigate } from "react-router-dom";
import { touchProjectVisited } from "../lib/tauri";
import { worktreeUrl } from "../lib/worktreeApi";

export function useNavigateWorkspace() {
  const navigate = useNavigate();
  return (
    projectId: string,
    worktreePath: string,
    preserveSidebar?: boolean,
  ) => {
    navigate(worktreeUrl(projectId, worktreePath), {
      state: preserveSidebar === undefined ? undefined : { preserveSidebar },
    });
    void touchProjectVisited(projectId).catch(() => {});
  };
}

/** Navigate with the exact Agent attachment so the workspace can reuse its client. */
export function useOpenAgentTerminal() {
  const navigate = useNavigate();
  return (attachment: HerdrOpenedWorkspace, context?: TerminalTaskContext) => {
    navigate(worktreeUrl(attachment.project_id, attachment.path), {
      state: {
        preserveSidebar: true,
        herdrAttachment: attachment,
        projectId: attachment.project_id,
        context,
      },
    });
  };
}
