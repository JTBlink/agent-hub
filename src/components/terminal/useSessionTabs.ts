import { sharedSpaceTarget } from "../../lib/terminalTabName";
import { useState } from "react";
import {
  isTerminalTabVisible,
  type TerminalTab,
} from "../../lib/terminalLayout";
import {
  isTuiTab,
  sessionTabs,
  tabCoreSession,
  type OwnedPanes,
} from "./terminalPaneProps";

interface Strip {
  ids: string[];
  /** Kept while a plain Shell, which belongs to no session, is selected. */
  session?: string;
  workspaceId?: string;
}

// Only explicitly selecting the TUI should reveal every shared session.
function fallbackStrip(
  tabs: TerminalTab[],
  owned: OwnedPanes,
  session?: string,
  workspaceId?: string,
) {
  const visibleTabs = sessionTabs(tabs, undefined, owned, session, workspaceId);
  const choices = session
    ? visibleTabs.filter((tab) => !isTuiTab(tab))
    : visibleTabs;
  return { visibleTabs, active: choices.at(-1) };
}

/**
 * Tabs of the selected Core session and Space in the current checkout. When the selected
 * tab ends, the selection moves within that session, never to another one.
 * An emptied strip keeps its session. `setActiveId` is called while rendering,
 * so it may only set state owned by the calling component.
 */
export function useSessionTabs(
  tabs: TerminalTab[],
  activeId: string,
  owned: OwnedPanes,
  scopeKey: string,
  setActiveId: (id: string) => void,
) {
  const [strips, setStrips] = useState(() => new Map<string, Strip>());
  const previous: Strip = strips.get(scopeKey) ?? { ids: [] };
  let selected = tabs.find((tab) => tab.id === activeId);
  if (!selected && previous.ids.includes(activeId)) {
    const priorIds = new Set(previous.ids);
    const remaining = tabs.filter(
      (tab) => priorIds.has(tab.id) && isTerminalTabVisible(tab),
    );
    selected = fallbackStrip(
      remaining,
      owned,
      previous.session,
      previous.workspaceId,
    ).active;
    if (selected) setActiveId(selected.id);
  }
  const space = selected && sharedSpaceTarget(selected);
  const session =
    space?.session ??
    (selected && tabCoreSession(selected, owned)) ??
    previous.session;
  const workspaceId =
    space?.workspace_id ??
    (session === previous.session ? previous.workspaceId : undefined);
  const scoped = sessionTabs(tabs, selected, owned, session, workspaceId);
  const ids = scoped.map((tab) => tab.id);
  // Pages outside a checkout have no scope and must not forget its session.
  if (
    scopeKey &&
    (previous.session !== session ||
      previous.workspaceId !== workspaceId ||
      previous.ids.length !== ids.length ||
      previous.ids.some((id, index) => id !== ids[index]))
  )
    setStrips(new Map(strips).set(scopeKey, { ids, session, workspaceId }));
  return {
    tabs: scoped,
    session,
    workspaceId,
    fallback: (visible: TerminalTab[]) =>
      fallbackStrip(visible, owned, session, workspaceId),
  };
}
