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

export function selectedTerminalPaneId(
  tab: TerminalTab | undefined,
  owned: Readonly<Record<string, { pane_id: string }>>,
) {
  if (!tab) return;
  const pane = tab.activePane;
  return (
    terminalPaneProps(tab, pane).herdrTarget?.pane_id ??
    owned[pane]?.pane_id ??
    pane
  );
}
