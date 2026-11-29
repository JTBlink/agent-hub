import {
  useLayoutEffect,
  useRef,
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

/** Each split owns a separate Core terminal address and an ordinary layout pane. */
export function useCoreTerminalActions(
  setTabs: Dispatch<SetStateAction<TerminalTab[]>>,
  select: (id: string) => void,
  onError: (message: string) => void,
  activeTabId: string | undefined,
  controls: RefObject<Map<string, PaneControl>>,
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
              [next.activePane]: {
                project_id: tab.projectId,
                path,
                target,
                tab_id: sharedTab?.tab_id,
                title: sharedTab?.label,
              },
            },
          },
        ];
      });
      if (!direction && selected.current === selectedAtStart) select(next.id);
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
