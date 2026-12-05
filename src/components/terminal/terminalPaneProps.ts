import { herdrEnabled } from "@app/herdr";
import type { TerminalTab } from "../../lib/terminalLayout";

export function terminalPaneProps(tab: TerminalTab, pane: string) {
  const attachment = herdrEnabled ? tab.paneAttachments?.[pane] : undefined;
  return {
    projectId: attachment?.project_id ?? tab.projectId,
    worktreePath: attachment?.path ?? tab.worktreePath,
    agent: attachment ? undefined : tab.agent,
    herdrTarget: herdrEnabled
      ? (attachment?.target ?? tab.herdrTarget)
      : undefined,
  };
}
