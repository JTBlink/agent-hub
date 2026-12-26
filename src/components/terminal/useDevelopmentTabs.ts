import { useState, type Dispatch, type SetStateAction } from "react";
import type { useSessionTabs } from "./useSessionTabs";
import {
  isTerminalTabVisible,
  type TerminalTab,
} from "../../lib/terminalLayout";

/**
 * Which tabs the strip shows. Log visibility belongs to the tab UI; the
 * service's launch object stays unchanged. A tab being closed leaves the strip
 * at once and stays in the layout until its terminals have ended.
 */
export function useDevelopmentTabs(
  { tabs, fallback }: ReturnType<typeof useSessionTabs>,
  activeId: string,
  setTabs: Dispatch<SetStateAction<TerminalTab[]>>,
  setActiveId: (id: string) => void,
) {
  const [closingIds, setClosingIds] = useState<string[]>([]);
  const visible = tabs.filter(
    (tab) => isTerminalTabVisible(tab) && !closingIds.includes(tab.id),
  );
  const selected = visible.find((tab) => tab.id === activeId);
  const { visibleTabs, active } = selected
    ? { visibleTabs: visible, active: selected }
    : fallback(visible);
  return {
    visibleTabs,
    active,
    closing: {
      ids: closingIds,
      mark: (id: string, closing: boolean) =>
        setClosingIds((previous) =>
          closing ? [...previous, id] : previous.filter((tab) => tab !== id),
        ),
    },
    revealService: (tab: TerminalTab) => {
      if (tab.development)
        setTabs((previous) =>
          previous.map((item) =>
            item.id === tab.id ? { ...item, developmentVisible: true } : item,
          ),
        );
    },
    hideService: (tab: TerminalTab) => {
      setTabs((previous) =>
        previous.map((item) =>
          item.id === tab.id ? { ...item, developmentVisible: false } : item,
        ),
      );
      if (active?.id === tab.id)
        setActiveId(
          fallback(visibleTabs.filter((item) => item.id !== tab.id)).active
            ?.id ?? "",
        );
    },
  };
}
