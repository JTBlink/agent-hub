import { useEffect, useState } from "react";
import { readWorktreeFile } from "../lib/worktreeApi";
import { taskWorkflowSkill, type IssueLaunchMode } from "../lib/taskPrompt";
import type { RepositoryTask } from "../lib/taskBrowserApi";

export function useTaskStartWorkflow(
  projectId: string,
  provider: RepositoryTask["provider"],
  path?: string,
  issueMode?: IssueLaunchMode,
) {
  const [resolved, setResolved] = useState<{
    projectId: string;
    path: string;
    instructions: string;
  }>();
  useEffect(() => {
    if (!path) return;
    let active = true;
    const finish = (instructions = "") => {
      if (active) setResolved({ projectId, path, instructions });
    };
    void readWorktreeFile(projectId, path, "AGENTS.md").then(finish, () =>
      finish(),
    );
    return () => {
      active = false;
    };
  }, [projectId, path]);
  const matches =
    path && resolved?.projectId === projectId && resolved.path === path;
  return {
    skill: matches
      ? taskWorkflowSkill(resolved.instructions, provider, issueMode)
      : undefined,
    loading: !!path && !matches,
  };
}
