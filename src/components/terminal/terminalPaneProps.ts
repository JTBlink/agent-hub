import { herdrEnabled } from "@app/herdr";
import {
  isHerdrCoreTarget,
  isHerdrTuiTarget,
  sameHerdrPane,
} from "../../integrations/herdr/contracts";
import {
  hasSharedHerdrTab,
  sharedSpaceTarget,
} from "../../lib/terminalTabName";
import type { TerminalSession } from "../../lib/terminalApi";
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

/** The tab's shared HC target, when it is the terminal this pane launched. */
export function ownedSharedTarget(
  tab: TerminalTab,
  owner: TerminalSession["core_terminal"],
) {
  const shared = tab.herdrTab?.target;
  return shared &&
    owner?.session === shared.session &&
    sameHerdrPane(owner, shared)
    ? shared
    : undefined;
}

/** Terminal to split. A tab launched here is known only by its shared HC tab. */
export function terminalSplitTarget(
  tab: TerminalTab,
  pane: string,
  owned: OwnedPanes,
) {
  return (
    terminalPaneProps(tab, pane).herdrTarget ??
    (pane === tab.activePane
      ? tab.herdrTab?.target
      : ownedSharedTarget(tab, owned[pane]))
  );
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

export type OwnedPanes = Readonly<
  Record<string, TerminalSession["core_terminal"]>
>;

export function tabCoreSession(tab: TerminalTab, owned: OwnedPanes) {
  const pane = tab.activePane;
  const attached = terminalPaneProps(tab, pane).herdrTarget;
  return isHerdrCoreTarget(attached)
    ? attached?.session
    : (owned[pane]?.session ?? tab.herdrTab?.session);
}

export function isTuiTab(tab: TerminalTab) {
  return isHerdrTuiTarget(terminalPaneProps(tab, tab.activePane).herdrTarget);
}

/** Scope the strip only. Background clients remain mounted and keep their output. */
export function sessionTabs(
  tabs: TerminalTab[],
  selected: TerminalTab | undefined,
  owned: OwnedPanes,
  session: string | undefined,
  workspaceId?: string,
) {
  if (!herdrEnabled) return tabs;
  if (selected && isTuiTab(selected))
    return tabs.filter((tab) => tab === selected || hasSharedHerdrTab(tab));
  if (!session) return tabs;
  return tabs.filter((tab) => {
    const space = sharedSpaceTarget(tab);
    const other = space?.session ?? tabCoreSession(tab, owned);
    if (other && other !== session) return false;
    return !space || !workspaceId || space.workspace_id === workspaceId;
  });
}
