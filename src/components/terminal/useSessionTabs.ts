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
  scopeKey: string;
  ids: string[];
  /** Kept while a plain Shell, which belongs to no session, is selected. */
  session?: string;
}

// Only explicitly selecting the TUI should reveal every shared session.
function fallbackStrip(
  tabs: TerminalTab[],
  owned: OwnedPanes,
  session?: string,
) {
  const visibleTabs = sessionTabs(tabs, undefined, owned, session);
  const choices = session
    ? visibleTabs.filter((tab) => !isTuiTab(tab))
    : visibleTabs;
  return { visibleTabs, active: choices.at(-1) };
}

/**
 * Tabs of the selected Core session in the current checkout. When the selected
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
  const [strip, setStrip] = useState<Strip>({ scopeKey, ids: [] });
  const previous: Strip =
    strip.scopeKey === scopeKey ? strip : { scopeKey, ids: [] };
  let selected = tabs.find((tab) => tab.id === activeId);
  if (!selected && previous.ids.includes(activeId)) {
    const priorIds = new Set(previous.ids);
    const remaining = tabs.filter(
      (tab) => priorIds.has(tab.id) && isTerminalTabVisible(tab),
    );
    selected = fallbackStrip(remaining, owned, previous.session).active;
    if (selected) setActiveId(selected.id);
  }
  const session =
    (selected && tabCoreSession(selected, owned)) ?? previous.session;
  const scoped = sessionTabs(tabs, selected, owned, session);
  const ids = scoped.map((tab) => tab.id);
  // Pages outside a checkout have no scope and must not forget its session.
  if (
    scopeKey &&
    (strip.scopeKey !== scopeKey ||
      strip.session !== session ||
      strip.ids.length !== ids.length ||
      strip.ids.some((id, index) => id !== ids[index]))
  )
    setStrip({ scopeKey, ids, session });
  return {
    tabs: scoped,
    session,
    fallback: (visible: TerminalTab[]) =>
      fallbackStrip(visible, owned, session),
  };
}
