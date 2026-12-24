import { cachedProjectWorktrees } from "../../../hooks/useProjectWorktrees";
import {
  isHerdrCoreTarget,
  sameHerdrPane,
} from "../../../integrations/herdr/contracts";
import type { Project } from "../../../lib/tauri";
import { herdrDirectoryKey } from "../lib/herdrWorkspaces";
import * as api from "../api";

type Opened = api.HerdrOpenedWorkspace;

export function useHerdrAgentSelection({
  session,
  coreSession,
  snapshot,
  projects,
  move,
  open,
  onError,
}: {
  session: string;
  coreSession: boolean;
  snapshot: api.HerdrSnapshot | null;
  projects: Project[];
  move: (value: Opened) => Promise<boolean | undefined>;
  open: (workspace: string, pane: string) => Promise<boolean>;
  onError: (error: unknown) => void;
}) {
  return async (agent: api.HerdrPane) => {
    const target = api.herdrTarget(session, agent);
    const path = herdrDirectoryKey(agent.cwd);
    const project =
      path &&
      (projects.find((item) => herdrDirectoryKey(item.path) === path) ??
        projects.find((item) =>
          cachedProjectWorktrees(item.id).some(
            (tree) => tree.available && herdrDirectoryKey(tree.path) === path,
          ),
        ));
    if (
      !coreSession ||
      !isHerdrCoreTarget(target) ||
      !agent.cwd ||
      !project ||
      !snapshot?.panes.some(
        (pane) =>
          pane.workspace_id === agent.workspace_id &&
          sameHerdrPane(pane, target),
      )
    ) {
      await open(agent.workspace_id, agent.pane_id);
      return;
    }
    const request = { project_id: project.id, path: agent.cwd, target };
    try {
      await move(request);
    } catch (cause) {
      onError(cause);
    }
  };
}
