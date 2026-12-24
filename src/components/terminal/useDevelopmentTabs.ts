import { useState, type Dispatch, type SetStateAction } from "react";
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
  tabs: TerminalTab[],
  activeId: string,
  setTabs: Dispatch<SetStateAction<TerminalTab[]>>,
  setActiveId: (id: string) => void,
) {
  const [closingIds, setClosingIds] = useState<string[]>([]);
  const visibleTabs = tabs.filter(
    (tab) => isTerminalTabVisible(tab) && !closingIds.includes(tab.id),
  );
  const active =
    visibleTabs.find((tab) => tab.id === activeId) ?? visibleTabs.at(-1);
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
          visibleTabs.filter((item) => item.id !== tab.id).at(-1)?.id ?? "",
        );
    },
  };
}
