import {
  isCodexGoal,
  type ShortcutIntent,
  type ToolbarEntry,
} from "../../../lib/terminalToolbar";
import type { AgentSelection, RemotePane } from "./api";
import { remoteAgentKind } from "./workspacePresentation";

export type RemoteShortcutPlan =
  | { run: "send"; kind: "prompt" | "command"; text: string }
  | { run: "spawn"; selection: AgentSelection }
  | { run: "refuse"; needs: "agent" | "shell" | "local" };

/**
 * Where a toolbar shortcut goes on a remote machine. Text enters the selected
 * terminal only; like the local toolbar, a prompt never falls back to a new tab.
 */
export function remoteShortcutPlan(
  entry: ToolbarEntry,
  launch: ShortcutIntent,
  pane?: Pick<RemotePane, "app">,
): RemoteShortcutPlan {
  const running = pane ? remoteAgentKind(pane.app) : undefined;
  if (launch.kind === "command")
    return pane && !running
      ? { run: "send", kind: "command", text: launch.command }
      : { run: "refuse", needs: "shell" };
  if (launch.kind === "prompt")
    return running
      ? { run: "send", kind: "prompt", text: launch.prompt }
      : { run: "refuse", needs: "agent" };
  // Both reuse a tab the desktop owns, which a remote machine does not have.
  if (entry.dedicated_tab || entry.fresh_context)
    return { run: "refuse", needs: "local" };
  const prompt = launch.prompt?.trim() || undefined;
  if (prompt && !entry.new_tab && !isCodexGoal(launch.agent, prompt)) {
    const expected = launch.agent === "claude_teams" ? "claude" : launch.agent;
    return running === expected
      ? { run: "send", kind: "prompt", text: prompt }
      : { run: "refuse", needs: "agent" };
  }
  return {
    run: "spawn",
    selection: { agent: launch.agent, scheme: launch.scheme_id, prompt },
  };
}
