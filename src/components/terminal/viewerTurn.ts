import { runHerdrAction } from "@app/herdr";
import {
  HERDR_MARK_SEEN,
  sameHerdrPane,
} from "../../integrations/herdr/contracts";
import type { CorePaneAppearance } from "../../lib/terminalLayout";
import type { PaneControl } from "./TerminalPane";
import { turnKey, type ViewerTurn } from "../../hooks/useViewedTurn";

export function localViewerTurn(
  appearance: CorePaneAppearance | undefined,
  viewer: PaneControl,
): ViewerTurn | undefined {
  const target = appearance?.target;
  const attached = viewer.coreTerminal ?? viewer.herdrTarget;
  if (
    !target ||
    !attached ||
    attached.session !== target.session ||
    !sameHerdrPane(target, attached)
  )
    return;
  return {
    key: turnKey(
      target.session,
      target.pane_id,
      target.terminal_id,
      target.revision,
    ),
    status: appearance.status,
    acknowledge: () => runHerdrAction(target, HERDR_MARK_SEEN),
  };
}
