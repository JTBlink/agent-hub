import { useEffect, useState } from "react";
import { getProjectSkills, type ProjectSkill } from "../lib/tauri";
import { workspaceSkillsCache } from "../lib/workspaceSkillsCache";

interface SkillInventory {
  lookup: number;
  projectId?: string;
  worktreePath?: string;
  agent: string;
  skills: ProjectSkill[];
  failed: boolean;
}

/** Load once per open picker and target. Typing a filter only changes local state. */
export function useAgentSidebarSkills(
  lookup?: number,
  agent?: string,
  projectId?: string,
  worktreePath?: string,
) {
  const [inventory, setInventory] = useState<SkillInventory>();
  useEffect(() => {
    if (lookup === undefined || !agent) return;
    let cancelled = false;
    void Promise.allSettled([
      projectId ? getProjectSkills(projectId, worktreePath) : [],
      workspaceSkillsCache.load(agent),
    ]).then(([project, global]) => {
      if (cancelled) return;
      setInventory({
        lookup,
        agent,
        projectId,
        worktreePath,
        failed:
          project.status === "rejected" ||
          global.status === "rejected" ||
          !!global.value,
        skills: [
          ...(project.status === "fulfilled"
            ? project.value.filter((skill) => skill.agent === agent)
            : []),
          ...(workspaceSkillsCache.getSnapshot()[agent] ?? []),
        ].filter((skill) => skill.enabled),
      });
    });
    return () => {
      cancelled = true;
    };
  }, [lookup, agent, projectId, worktreePath]);

  const current =
    inventory &&
    inventory.lookup === lookup &&
    inventory.agent === agent &&
    inventory?.projectId === projectId &&
    inventory?.worktreePath === worktreePath
      ? inventory
      : undefined;
  return {
    skills: current?.skills ?? [],
    failed: current?.failed ?? false,
    loading: !!agent && !current,
  };
}
