import { useEffect, useState } from "react";
import {
  getGlobalSkillMentions,
  getProjectSkillMentions,
  type SkillMention,
} from "../lib/tauri";

interface SkillInventory {
  lookup: number;
  projectId?: string;
  worktreePath?: string;
  agent: string;
  skills: SkillMention[];
  failed: boolean;
}

/**
 * Load once per open picker and target. Typing a filter only changes local state.
 * The mention commands return the agent's enabled skills from frontmatter
 * alone, without the content hashing the skills pages need.
 */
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
      projectId ? getProjectSkillMentions(projectId, agent, worktreePath) : [],
      getGlobalSkillMentions(agent),
    ]).then(([project, global]) => {
      if (cancelled) return;
      setInventory({
        lookup,
        agent,
        projectId,
        worktreePath,
        failed: project.status === "rejected" || global.status === "rejected",
        skills: [project, global].flatMap((result) =>
          result.status === "fulfilled" ? result.value : [],
        ),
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
