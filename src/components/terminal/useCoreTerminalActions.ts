import {
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import { getHerdrSnapshot, moveHerdrCoreTab, runHerdrAction } from "@app/herdr";
import {
  createTerminalTab,
  createTerminalPane,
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
import { ownedSharedTarget } from "./terminalPaneProps";
import { useTranslation } from "react-i18next";
import { restoreForClose } from "./corePaneLaunch";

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
  sharedTab?: { tab_id: string; label: string };
} & (
  | { next: TerminalTab; direction?: undefined }
  | { next: string; direction: TerminalTab["direction"] }
);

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
              next,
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

function sharedTabLocation(tab: TerminalTab) {
  if (tab.herdrTab) return tab.herdrTab;
  for (const item of Object.values(tab.paneAttachments ?? {})) {
    if (item.tab_id && isHerdrCoreTarget(item.target))
      return {
        session: item.target.session,
        workspace_id: item.target.workspace_id,
        tab_id: item.tab_id,
      };
  }
}

function moveTab(
  tabs: TerminalTab[],
  source: string,
  anchor: string,
  before: boolean,
) {
  const item = tabs.find((tab) => tab.id === source);
  if (!item || !tabs.some((tab) => tab.id === anchor)) return tabs;
  return tabs.flatMap((tab) => {
    if (tab.id === source) return [];
    if (tab.id === anchor) return before ? [item, tab] : [tab, item];
    return [tab];
  });
}

/** Each split owns a separate Core terminal address and an ordinary layout pane. */
export function useCoreTerminalActions(
  setTabs: Dispatch<SetStateAction<TerminalTab[]>>,
  select: (id: string) => void,
  onError: (message: string) => void,
  activeTabId: string | undefined,
  controls: RefObject<Map<string, PaneControl>>,
  tabs: TerminalTab[],
  refreshCoreTabs: () => void,
  /** Lets the strip drop a tab at once while its terminals are still ending. */
  onClosing?: (tabId: string, closing: boolean) => void,
) {
  const { t } = useTranslation();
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
      const creation = direction
        ? { direction, next: createTerminalPane() }
        : {
            next: createTerminalTab(tab.projectId, undefined, path, {
              source: "tab_menu",
            }),
          };
      const apply = (tabs: TerminalTab[]) =>
        attachCreatedTerminal(
          tabs,
          { source: tab, target, sharedTab, ...creation },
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
  const close = async (
    tab: TerminalTab,
    pane?: string,
    waitForLocalClose = false,
  ) => {
    if (closingTabs.current.has(tab.id)) return false;
    closingTabs.current.add(tab.id);
    onError("");
    // Ending a terminal waits for its program. The tab stays in the layout
    // until that is confirmed, so a failed close can show it again.
    const closesTab = !pane || tab.panes.length === 1;
    if (closesTab) onClosing?.(tab.id, true);
    try {
      const closed = await Promise.allSettled(
        (pane ? [pane] : tab.panes).map(async (id) => {
          const launch = tab.launches?.[id];
          const retryTarget =
            launch && !controls.current.has(id)
              ? await restoreForClose(
                  launch,
                  () => new Error(t("herdr.scopeChanged")),
                )
              : undefined;
          // The saved terminal is gone. Never fall back to a recycled address.
          if (retryTarget === null) return id;
          const control = controls.current.get(id);
          const target =
            tab.paneAttachments?.[id]?.target ??
            retryTarget ??
            control?.herdrTarget ??
            ownedSharedTarget(tab, control?.coreTerminal) ??
            (tab.panes.length === 1 ? tab.herdrTarget : undefined);
          if (target && isHerdrCoreTarget(target)) {
            await runHerdrAction(target, "close");
          } else if (control?.coreTerminal || waitForLocalClose) {
            if (!control?.closeSession)
              throw new Error(t("herdr.scopeChanged"));
            await control.closeSession();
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
      if (closesTab) onClosing?.(tab.id, false);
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
  const canMoveTab = (source: TerminalTab, anchor: TerminalTab) => {
    if (
      source.id === anchor.id ||
      source.projectId !== anchor.projectId ||
      source.worktreePath !== anchor.worktreePath
    )
      return false;
    const from = sharedTabLocation(source);
    if (!from)
      return !source.panes.some(
        (pane) => controls.current.get(pane)?.coreTerminal,
      );
    const to = sharedTabLocation(anchor);
    return (
      from.workspace_id === to?.workspace_id && from.session === to.session
    );
  };
  const reorder = async (
    source: TerminalTab,
    anchor: TerminalTab,
    before: boolean,
  ) => {
    if (!canMoveTab(source, anchor) || pending.current) return;
    onError("");
    const from = sharedTabLocation(source);
    const to = sharedTabLocation(anchor);
    if (from && to) {
      pending.current = true;
      try {
        await moveHerdrCoreTab(
          from.session,
          from.workspace_id,
          from.tab_id,
          to.tab_id,
          before,
        );
      } catch (error) {
        onError(getErrorMessage(error, String(error)));
        return;
      } finally {
        pending.current = false;
        refreshCoreTabs();
      }
    }
    setTabs((tabs) => moveTab(tabs, source.id, anchor.id, before));
  };
  return {
    run,
    close,
    closeForHandoff: (tab: TerminalTab, pane: string) => close(tab, pane, true),
    rename,
    tabOrder: { canMove: canMoveTab, onMove: reorder },
  };
}
