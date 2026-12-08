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
