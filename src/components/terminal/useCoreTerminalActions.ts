import {
  useLayoutEffect,
  useRef,
  type Dispatch,
  type SetStateAction,
} from "react";
import { runHerdrAction } from "@app/herdr";
import {
  createTerminalTab,
  TERMINAL_PANE_LIMIT,
  type TerminalTab,
} from "../../lib/terminalLayout";
import { splitTerminalPane } from "../../lib/terminalPaneLayout";
import { isHerdrCoreTarget } from "../../integrations/herdr/contracts";
import { getErrorMessage } from "../../lib/error";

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

/** Each split owns a separate Core terminal address and an ordinary layout pane. */
export function useCoreTerminalActions(
  setTabs: Dispatch<SetStateAction<TerminalTab[]>>,
  select: (id: string) => void,
  onError: (message: string) => void,
  activeTabId?: string,
) {
  const pending = useRef(false);
  const selected = useRef(activeTabId);
  useLayoutEffect(() => {
    selected.current = activeTabId;
  }, [activeTabId]);
  const run = async (
    tab: TerminalTab,
    direction?: TerminalTab["direction"],
  ) => {
    const attachment = tab.paneAttachments?.[tab.activePane];
    if (!attachment || !isHerdrCoreTarget(attachment.target) || pending.current)
      return;
    pending.current = true;
    onError("");
    try {
      const result = await runHerdrAction(
        attachment.target,
        direction
          ? direction === "horizontal"
            ? "split_right"
            : "split_down"
          : "new_tab",
      );
      const target = result.target;
      if (!target) return;
      const next = createTerminalTab(tab.projectId, undefined, attachment.path);
      setTabs((tabs) => {
        if (
          tabs.reduce((count, item) => count + item.panes.length, 0) >=
          TERMINAL_PANE_LIMIT
        )
          return tabs;
        const current = tabs.find((item) => item.id === tab.id);
        if (!current?.panes.includes(tab.activePane)) return tabs;
        if (direction)
          return tabs.map((item) =>
            item.id === tab.id
              ? openCorePane(
                  { ...item, activePane: tab.activePane },
                  next.activePane,
                  target,
                  direction,
                )
              : item,
          );
        return [
          ...tabs,
          {
            ...next,
            paneAttachments: {
              [next.activePane]: { ...attachment, target },
            },
          },
        ];
      });
      if (!direction && selected.current === tab.id) select(next.id);
    } catch (error) {
      onError(getErrorMessage(error, String(error)));
    } finally {
      pending.current = false;
    }
  };
  const stop = async (
    target: TerminalTab["herdrTarget"],
    onStopped: () => void,
  ) => {
    if (!target || !isHerdrCoreTarget(target)) return false;
    try {
      await runHerdrAction(target, "close");
      onStopped();
      return true;
    } catch (error) {
      onError(getErrorMessage(error, String(error)));
      return false;
    }
  };
  return { run, stop };
}
