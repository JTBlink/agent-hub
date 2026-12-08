import { useRef } from "react";
import { cachedProjectWorktrees } from "../../../hooks/useProjectWorktrees";
import {
  HERDR_AGENT_DONE,
  HERDR_MARK_SEEN,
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
  onSeen,
  onError,
}: {
  session: string;
  coreSession: boolean;
  snapshot: api.HerdrSnapshot | null;
  projects: Project[];
  move: (value: Opened) => Promise<boolean | undefined>;
  open: (
    workspace: string,
    pane: string,
    onOpened: (value: Opened) => void,
  ) => Promise<boolean>;
  onSeen: () => void;
  onError: (error: unknown) => void;
}) {
  const markingSeen = useRef(new Set<string>());
  return async (agent: api.HerdrPane) => {
    const target = api.herdrTarget(session, agent);
    const markSelectedSeen = async (opened: Opened) => {
      if (
        !coreSession ||
        (agent.display_status ?? agent.agent_status) !== HERDR_AGENT_DONE ||
        !sameHerdrPane(opened.target, target)
      )
        return;
      const key = JSON.stringify([
        session,
        target.pane_id,
        target.terminal_id,
        target.revision,
      ]);
      if (markingSeen.current.has(key)) return;
      markingSeen.current.add(key);
      try {
        await api.runHerdrAction(target, HERDR_MARK_SEEN);
        onSeen();
      } catch (cause) {
        onError(cause);
      } finally {
        markingSeen.current.delete(key);
      }
    };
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
      await open(
        agent.workspace_id,
        agent.pane_id,
        (value) => void markSelectedSeen(value),
      );
      return;
    }
    const request = { project_id: project.id, path: agent.cwd, target };
    try {
      if (await move(request)) await markSelectedSeen(request);
    } catch (cause) {
      onError(cause);
    }
  };
}
