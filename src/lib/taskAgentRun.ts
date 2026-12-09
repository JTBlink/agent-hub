import type { HerdrPane } from "../integrations/herdr/contracts";

export type TaskAgentRunState = "starting" | "working" | "blocked";
export const TASK_AGENT_RUNS_CHANGED = "agent-hub:task-agent-runs-changed";

export interface TaskAgentPane {
  session: string;
  pane: HerdrPane;
  path?: string;
}

export interface TaskAgentRun extends TaskAgentPane {
  state: TaskAgentRunState;
}

export interface TaskAgentRunScope {
  runPrefix: string;
  legacyPrefix?: string;
  worktrees?: readonly string[];
}

export function taskAgentRunState(
  pane: HerdrPane,
  { runPrefix, legacyPrefix, worktrees }: TaskAgentRunScope,
): TaskAgentRunState | undefined {
  const name = pane.name ?? "";
  const named = name.startsWith(`${runPrefix}-`);
  const legacy =
    legacyPrefix &&
    pane.cwd &&
    worktrees?.includes(pane.cwd) &&
    name.startsWith(`${legacyPrefix}-`) &&
    /^[a-f0-9]{6}$/.test(name.slice(legacyPrefix.length + 1));
  if (!named && !legacy) return undefined;
  if (pane.agent_status === "working" || pane.agent_status === "blocked")
    return pane.agent_status;
  if (named && pane.revision === 0 && pane.agent_status !== "done")
    return "starting";
}

const priority: Record<TaskAgentRunState, number> = {
  starting: 0,
  working: 1,
  blocked: 2,
};

export function currentTaskAgentRun(
  panes: readonly TaskAgentPane[],
  runPrefix: string,
): TaskAgentRun | undefined {
  let current: TaskAgentRun | undefined;
  for (const entry of panes) {
    const state = taskAgentRunState(entry.pane, { runPrefix });
    if (state && (!current || priority[state] > priority[current.state]))
      current = { ...entry, state };
  }
  return current;
}
