import { isHerdrCoreTarget } from "../../../integrations/herdr/contracts";
import type { HerdrOpenedWorkspace, HerdrTarget } from "../lib/herdrControlApi";
import {
  createTerminalTab,
  terminalHerdrSession,
  type TerminalTab,
} from "../../../lib/terminalLayout";
import { removeTerminalPane } from "../../../lib/terminalPaneLayout";

function matches(
  tab: TerminalTab,
  pane: string,
  session: string,
  target?: HerdrTarget,
) {
  const current = tab.paneAttachments?.[pane]?.target ?? tab.herdrTarget;
  if (target && isHerdrCoreTarget(target))
    return current?.terminal_id === target.terminal_id;
  return (
    !isHerdrCoreTarget(current) && terminalHerdrSession(tab, pane) === session
  );
}

/** A Core viewer is keyed by terminal identity. Legacy TUI viewers are keyed by session. */
export function findHerdrClient(
  tabs: TerminalTab[],
  session: string,
  target?: HerdrTarget,
) {
  for (const tab of tabs) {
    const pane = [
      tab.activePane,
      ...tab.panes.filter((id) => id !== tab.activePane),
    ].find((id) => matches(tab, id, session, target));
    if (pane) return { tab, pane };
  }
}

/** Retain one client PTY; remove only duplicate clients, preserving unrelated shell panes. */
export function attachHerdrClient(
  tabs: TerminalTab[],
  opened: HerdrOpenedWorkspace,
  preferred?: { tab: TerminalTab; pane: string },
) {
  const session = opened.target.session;
  const existing =
    findHerdrClient(tabs, session, opened.target) ??
    (preferred &&
    !terminalHerdrSession(
      tabs.find((tab) => tab.id === preferred.tab.id) ?? preferred.tab,
      preferred.pane,
    )
      ? preferred
      : undefined);
  const client =
    existing ??
    (() => {
      const tab = createTerminalTab(opened.project_id, undefined, opened.path);
      return { tab, pane: tab.activePane };
    })();
  const next = tabs.flatMap((tab) => {
    let value = tab;
    for (const pane of tab.panes) {
      if (
        !matches(tab, pane, session, opened.target) ||
        (tab.id === client.tab.id && pane === client.pane)
      )
        continue;
      value = removeTerminalPane(value, pane);
      const attachments = { ...value.paneAttachments };
      delete attachments[pane];
      value = { ...value, paneAttachments: attachments };
    }
    if (!value.panes.length) return [];
    if (value.id === client.tab.id) {
      value = {
        ...value,
        activePane: client.pane,
        paneAttachments: { ...value.paneAttachments, [client.pane]: opened },
      };
    }
    return [value];
  });
  if (!tabs.some((tab) => tab.id === client.tab.id)) {
    next.push({
      ...client.tab,
      paneAttachments: { [client.pane]: opened },
    });
  }
  return { tabs: next, tabId: client.tab.id, client };
}
