import { isHerdrCoreTarget } from "../integrations/herdr/contracts";
import { terminalHerdrSession, type TerminalTab } from "./terminalLayout";

/** Custom names take priority over the active pane's Herdr session. */
export function terminalTabName(tab: TerminalTab): string | undefined {
  const session = terminalHerdrSession(tab, tab.activePane);
  const target =
    tab.paneAttachments?.[tab.activePane]?.target ?? tab.herdrTarget;
  return (
    tab.title ||
    (isHerdrCoreTarget(target)
      ? `hc-${target!.pane_id.slice(3)}`
      : session
        ? `herdr-${session}`
        : undefined)
  );
}
