import {
  isCodexGoal,
  type ShortcutIntent,
  type ToolbarEntry,
} from "../../../lib/terminalToolbar";
import type {
  AgentSelection,
  RemotePane,
  RemoteSendKind,
  RemoteTab,
} from "./api";
import { remoteAgentKind } from "./workspacePresentation";

export type RemoteShortcutPlan =
  | { run: "send"; kind: RemoteSendKind; text: string }
  /** Sends to the shortcut's own terminal and shows it. */
  | {
      run: "reuse";
      kind: RemoteSendKind;
      text: string;
      tab: string;
      pane: RemotePane;
    }
  /** Only shows the shortcut's own terminal while it is starting or working. */
  | { run: "reveal"; tab: string; pane: RemotePane }
  /** Types into the selected shell, or a new one when it is not at its prompt. */
  | { run: "command"; text: string; newTab: boolean }
  /** Starts the Agent in the selected shell, or a new tab when it is not at its prompt. */
  | { run: "start"; selection: AgentSelection }
  | { run: "spawn"; selection: AgentSelection; shortcut?: string }
  | { run: "refuse"; needs: "agent" | "inspection" };

/** Where a toolbar shortcut goes on a remote machine, as the local toolbar decides it. */
export function remoteShortcutPlan(
  entry: ToolbarEntry,
  launch: ShortcutIntent,
  pane?: Pick<RemotePane, "app">,
  tabs: readonly RemoteTab[] = [],
): RemoteShortcutPlan {
  const running = pane ? remoteAgentKind(pane.app) : undefined;
  if (launch.kind === "command")
    return { run: "command", text: launch.command, newTab: !!entry.new_tab };
  if (launch.kind === "prompt")
    return running
      ? { run: "send", kind: "prompt", text: launch.prompt }
      : { run: "refuse", needs: "agent" };
  const prompt = launch.prompt?.trim() || undefined;
  const expected = launch.agent === "claude_teams" ? "claude" : launch.agent;
  const selection = { agent: launch.agent, scheme: launch.scheme_id, prompt };
  if (!prompt)
    return {
      run: pane && !pane.app && !entry.new_tab ? "start" : "spawn",
      selection,
    };
  const goal = isCodexGoal(launch.agent, prompt);
  // Saved dedicated shortcuts also carry `new_tab`, for older desktops.
  if (entry.dedicated_tab || entry.fresh_context) {
    const own = tabs.flatMap((tab) =>
      tab.panes
        .filter((pane) => pane.shortcut === entry.id)
        .map((pane) => ({ tab: tab.id, pane })),
    );
    if (!own.length) return { run: "spawn", selection, shortcut: entry.id };
    const { app, status } = own[0].pane;
    if (own.length > 1 || (app && remoteAgentKind(app) !== expected))
      return { run: "refuse", needs: "inspection" };
    if (!app || status === "working") return { run: "reveal", ...own[0] };
    const kind = entry.fresh_context || goal ? "fresh" : "dedicated";
    return { run: "reuse", kind, text: prompt, ...own[0] };
  }
  if (goal || entry.new_tab) return { run: "spawn", selection };
  return running === expected
    ? { run: "send", kind: "prompt", text: prompt }
    : { run: "refuse", needs: "agent" };
}
