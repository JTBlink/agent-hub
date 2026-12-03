import {
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import { getHerdrSnapshot, runHerdrAction } from "@app/herdr";
import {
  createTerminalTab,
  TERMINAL_PANE_LIMIT,
  type TerminalTab,
} from "../../lib/terminalLayout";
import {
  removeTerminalPane,
  splitTerminalPane,
} from "../../lib/terminalPaneLayout";
import { herdrTabForTarget } from "../../lib/terminalTabName";
import {
  isHerdrCoreTarget,
  sameHerdrPane,
} from "../../integrations/herdr/contracts";
import { getErrorMessage } from "../../lib/error";
import type { PaneControl } from "./TerminalPane";

export function openCorePane(
  tab: TerminalTab,
  pane: string,
  target: NonNullable<TerminalTab["herdrTarget"]>,
  direction: TerminalTab["direction"],
) {
  const split = splitTerminalPane(tab, pane, direction);
  return {
    ...split,
    paneAttachments: {
      ...split.paneAttachments,
      [pane]: { project_id: tab.projectId, path: tab.worktreePath!, target },
    },
  };
}

type CreatedTerminal = {
  source: TerminalTab;
  target: NonNullable<TerminalTab["herdrTarget"]>;
  next: TerminalTab;
  sharedTab?: { tab_id: string; label: string };
  direction?: TerminalTab["direction"];
};

function coreClient(
  tabs: TerminalTab[],
  target: CreatedTerminal["target"],
  controls: RefObject<Map<string, PaneControl>>,
) {
  for (const tab of tabs) {
    const pane = tab.panes.find((id) => {
      const identity =
        tab.paneAttachments?.[id]?.target ??
        controls.current.get(id)?.coreTerminal;
      return (
        identity?.session === target.session && sameHerdrPane(identity, target)
      );
    });
    if (pane) return { tab, pane };
  }
}

function attachCreatedTerminal(
  tabs: TerminalTab[],
  request: CreatedTerminal,
  controls: RefObject<Map<string, PaneControl>>,
) {
  const { source: tab, target, next, sharedTab, direction } = request;
  const path = tab.worktreePath!;
  const current = tabs.find((item) => item.id === tab.id);
  if (!current?.panes.includes(tab.activePane)) return { tabs };
  // Polling may attach the published terminal before the action's IPC reply arrives.
  const existing = coreClient(tabs, target, controls);
  if (existing) {
    const { tab, pane } = existing;
    return {
      tabs:
        direction && tab.activePane !== pane
          ? tabs.map((item) =>
              item.id === tab.id ? { ...item, activePane: pane } : item,
            )
          : tabs,
      tabId: tab.id,
    };
  }
  if (
    tabs.reduce((count, item) => count + item.panes.length, 0) >=
    TERMINAL_PANE_LIMIT
  )
    return { tabs };
  if (direction)
    return {
      tabs: tabs.map((item) =>
        item.id === tab.id
          ? openCorePane(
              { ...item, activePane: tab.activePane },
              next.activePane,
              target,
              direction,
            )
          : item,
      ),
      tabId: current.id,
    };
  const index = tabs.indexOf(current);
  return {
    tabs: [
      ...tabs.slice(0, index + 1),
      {
        ...next,
        paneAttachments: {
          [next.activePane]: {
            project_id: tab.projectId,
            path,
            target,
            tab_id: sharedTab?.tab_id,
            title: sharedTab?.label,
          },
        },
      },
      ...tabs.slice(index + 1),
    ],
    tabId: next.id,
  };
}

/** Each split owns a separate Core terminal address and an ordinary layout pane. */
export function useCoreTerminalActions(
  setTabs: Dispatch<SetStateAction<TerminalTab[]>>,
  select: (id: string) => void,
  onError: (message: string) => void,
  activeTabId: string | undefined,
  controls: RefObject<Map<string, PaneControl>>,
  tabs: TerminalTab[],
) {
  const pending = useRef(false);
  const selected = useRef(activeTabId);
  const [focusRequest, setFocusRequest] = useState<{
    target: CreatedTerminal["target"];
    selectedAtStart?: string;
  }>();
  const handledFocus = useRef<typeof focusRequest>(undefined);
  useLayoutEffect(() => {
    selected.current = activeTabId;
  }, [activeTabId]);
  useLayoutEffect(() => {
    if (!focusRequest || handledFocus.current === focusRequest) return;
    handledFocus.current = focusRequest;
    if (selected.current !== focusRequest.selectedAtStart) return;
    const client = coreClient(tabs, focusRequest.target, controls);
    if (client) select(client.tab.id);
  }, [focusRequest, tabs, controls, select]);
  const run = async (
    tab: TerminalTab,
    direction?: TerminalTab["direction"],
  ) => {
    const source =
      tab.paneAttachments?.[tab.activePane]?.target ??
      tab.herdrTarget ??
      tab.herdrTab?.target;
    const path = tab.worktreePath;
    if (!source || !path || !isHerdrCoreTarget(source) || pending.current)
      return;
    const selectedAtStart = selected.current;
    pending.current = true;
    onError("");
    try {
      const result = await runHerdrAction(
        source,
        direction
          ? direction === "horizontal"
            ? "split_right"
            : "split_down"
          : "new_tab",
      );
      const target = result.target;
      if (!target) return;
      const snapshot = direction
        ? undefined
        : await getHerdrSnapshot(target.session).catch(() => undefined);
      const sharedTab = snapshot && herdrTabForTarget(snapshot, target);
      const next = createTerminalTab(tab.projectId, undefined, path);
      const apply = (tabs: TerminalTab[]) =>
        attachCreatedTerminal(
          tabs,
          { source: tab, target, next, sharedTab, direction },
          controls,
        );
      setTabs((tabs) => apply(tabs).tabs);
      if (!direction) setFocusRequest({ target, selectedAtStart });
    } catch (error) {
      onError(getErrorMessage(error, String(error)));
    } finally {
      pending.current = false;
    }
  };
  const closingTabs = useRef(new Set<string>());
  const close = async (tab: TerminalTab, pane?: string) => {
    if (closingTabs.current.has(tab.id)) return false;
    closingTabs.current.add(tab.id);
    onError("");
    try {
      const closed = await Promise.allSettled(
        (pane ? [pane] : tab.panes).map(async (id) => {
          const control = controls.current.get(id);
          const shared = tab.herdrTab?.target;
          const target =
            tab.paneAttachments?.[id]?.target ??
            control?.herdrTarget ??
            (shared &&
            control?.coreTerminal?.session === shared.session &&
            sameHerdrPane(control.coreTerminal, shared)
              ? shared
              : undefined) ??
            (tab.panes.length === 1 ? tab.herdrTarget : undefined);
          if (target && isHerdrCoreTarget(target)) {
            await runHerdrAction(target, "close");
          } else {
            await control?.closeOwnedCore?.();
          }
          return id;
        }),
      );
      const error = closed.find((result) => result.status === "rejected");
      if (error?.status === "rejected")
        onError(getErrorMessage(error.reason, String(error.reason)));
      const removed = closed.flatMap((result) =>
        result.status === "fulfilled" ? [result.value] : [],
      );
      if (!removed.length) return false;
      setTabs((current) =>
        current.flatMap((item) => {
          if (item.id !== tab.id) return [item];
          const remaining = removed.reduce(removeTerminalPane, item);
          return remaining.panes.length ? [remaining] : [];
        }),
      );
      return !error;
    } finally {
      closingTabs.current.delete(tab.id);
    }
  };
  const rename = async (tab: TerminalTab, title: string) => {
    const source =
      tab.paneAttachments?.[tab.activePane]?.target ?? tab.herdrTab?.target;
    if (!source || pending.current) return;
    pending.current = true;
    onError("");
    try {
      await runHerdrAction(source, "rename_tab", title);
      const snapshot = await getHerdrSnapshot(source.session).catch(
        () => undefined,
      );
      const shared = snapshot && herdrTabForTarget(snapshot, source);
      if (!shared) return;
      setTabs((tabs) =>
        tabs.map((item) =>
          item.id === tab.id
            ? {
                ...item,
                ...(item.herdrTab ? { herdrTitle: shared.label } : {}),
                paneAttachments: Object.fromEntries(
                  Object.entries(item.paneAttachments ?? {}).map(
                    ([pane, attachment]) => [
                      pane,
                      attachment.tab_id === shared.tab_id
                        ? { ...attachment, title: shared.label }
                        : attachment,
                    ],
                  ),
                ),
              }
            : item,
        ),
      );
    } catch (error) {
      onError(getErrorMessage(error, String(error)));
    } finally {
      pending.current = false;
    }
  };
  return { run, close, rename };
}
