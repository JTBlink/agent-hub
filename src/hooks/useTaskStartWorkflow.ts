import { useEffect, useState } from "react";
import { readWorktreeFile } from "../lib/worktreeApi";
import { taskWorkflowSkill } from "../lib/taskPrompt";

export function useTaskStartWorkflow(projectId: string, path?: string) {
  const [resolved, setResolved] = useState<{
    projectId: string;
    path: string;
    skill?: string;
  }>();
  useEffect(() => {
    if (!path) return;
    let active = true;
    const finish = (skill?: string) => {
      if (active) setResolved({ projectId, path, skill });
    };
    void readWorktreeFile(projectId, path, "AGENTS.md").then(
      (text) => finish(taskWorkflowSkill(text)),
      () => finish(),
    );
    return () => {
      active = false;
    };
  }, [projectId, path]);
  const matches =
    path && resolved?.projectId === projectId && resolved.path === path;
  return {
    skill: matches ? resolved.skill : undefined,
    loading: !!path && !matches,
  };
}
