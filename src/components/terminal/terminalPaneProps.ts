import { herdrEnabled } from "@app/herdr";
import {
  isHerdrCoreTarget,
  isHerdrTuiTarget,
  sameHerdrPane,
} from "../../integrations/herdr/contracts";
import { hasSharedHerdrTab } from "../../lib/terminalTabName";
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
  owned: Readonly<Record<string, TerminalSession["core_terminal"]>>,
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

/** Scope the strip only. Background clients remain mounted and keep their output. */
export function sessionTabs(
  tabs: TerminalTab[],
  activeId: string,
  owned: Readonly<Record<string, TerminalSession["core_terminal"]>>,
) {
  const selected = tabs.find((tab) => tab.id === activeId);
  if (!herdrEnabled || !selected) return tabs;
  const target = terminalPaneProps(selected, selected.activePane).herdrTarget;
  if (isHerdrTuiTarget(target))
    return tabs.filter((tab) => tab === selected || hasSharedHerdrTab(tab));

  const coreSession = (tab: TerminalTab) => {
    const pane = tab.activePane;
    const attached = terminalPaneProps(tab, pane).herdrTarget;
    return isHerdrCoreTarget(attached)
      ? attached?.session
      : (owned[pane]?.session ?? tab.herdrTab?.session);
  };
  const session = coreSession(selected);
  if (!session) return tabs;
  return tabs.filter((tab) => {
    const other = coreSession(tab);
    return !other || other === session;
  });
}
