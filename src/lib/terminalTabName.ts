import {
  isHerdrCoreTarget,
  isHerdrAppSpace,
  type HerdrSnapshot,
  type HerdrTarget,
} from "../integrations/herdr/contracts";
import { terminalHerdrSession, type TerminalTab } from "./terminalLayout";
import { herdrAgentLabel } from "./terminalAgents";

export type CoreTerminalLocator = Pick<HerdrTarget, "pane_id" | "terminal_id"> &
  Partial<Pick<HerdrTarget, "workspace_id">>;

export function herdrPaneForTarget(
  snapshot: HerdrSnapshot,
  target: CoreTerminalLocator,
) {
  return snapshot.panes.find(
    (pane) =>
      (!target.workspace_id || pane.workspace_id === target.workspace_id) &&
      pane.pane_id === target.pane_id &&
      pane.terminal_id === target.terminal_id,
  );
}

export function herdrTabForTarget(
  snapshot: HerdrSnapshot,
  target: CoreTerminalLocator,
) {
  const pane = herdrPaneForTarget(snapshot, target);
  if (!pane) return;
  return snapshot.tabs.find(
    (tab) =>
      tab.workspace_id === pane.workspace_id && tab.tab_id === pane.tab_id,
  );
}

/** A local split can have focus while its siblings still belong to a Space. */
export function sharedSpaceTarget(tab: TerminalTab) {
  const target =
    tab.paneAttachments?.[tab.activePane]?.target ??
    tab.herdrTab?.target ??
    tab.herdrTarget ??
    Object.values(tab.paneAttachments ?? {})[0]?.target;
  return target &&
    isHerdrCoreTarget(target) &&
    isHerdrAppSpace(target.workspace_id)
    ? target
    : undefined;
}

export function hasSharedHerdrTab(tab: TerminalTab): boolean {
  return (
    !!tab.herdrTab ||
    tab.panes.some((pane) => !!tab.paneAttachments?.[pane]?.tab_id)
  );
}

/** Shared tabs use the HC label; ordinary terminals retain their local name. */
export function terminalTabName(tab: TerminalTab): string | undefined {
  const session = terminalHerdrSession(tab, tab.activePane);
  const attachment = tab.paneAttachments?.[tab.activePane];
  const target = attachment?.target ?? tab.herdrTarget;
  return (
    (attachment?.tab_id ? attachment.title : undefined) ||
    (tab.herdrTab ? tab.herdrTitle : undefined) ||
    tab.title ||
    attachment?.title ||
    tab.herdrTitle ||
    (isHerdrCoreTarget(target)
      ? `hc-${target!.pane_id.slice(3)}`
      : session
        ? `herdr-${session}`
        : undefined)
  );
}

export function terminalTabLabel(
  tab: TerminalTab,
  index: number,
  fallback: string,
) {
  const agent = tab.agent && herdrAgentLabel(tab.agent);
  return (
    terminalTabName(tab) ??
    (agent && tab.launchSchemeName
      ? `${agent} · ${tab.launchSchemeName}`
      : `${agent || fallback} ${index + 1}`)
  );
}
