import { useState, type ComponentProps } from "react";
import {
  HerdrSpaceDialog,
  type HerdrSpaceDialogRequest,
} from "../components/HerdrSpaceDialog";
import type { HerdrSnapshot, HerdrWorkspace } from "../lib/herdrControlApi";

// Core lists a shared pane once, but each space keeps its own layout reference.
function collectPaneIds(layout: unknown, ids: Set<string>) {
  if (!layout || typeof layout !== "object") return;
  if ("pane" in layout && typeof layout.pane === "string") ids.add(layout.pane);
  if ("children" in layout && Array.isArray(layout.children)) {
    for (const child of layout.children) collectPaneIds(child, ids);
  }
}

/** One dialog for creating, renaming and closing local spaces. */
export function useHerdrSpaceDialog(
  snapshot: HerdrSnapshot | null,
  options: Pick<ComponentProps<typeof HerdrSpaceDialog>, "disabled" | "submit">,
) {
  const [request, open] = useState<HerdrSpaceDialogRequest | null>(null);
  return {
    open,
    manage: (
      action: "rename" | "close",
      { workspace_id: workspaceId, label }: HerdrWorkspace,
    ) => {
      if (action === "rename") return open({ action, workspaceId, label });
      if (!snapshot) return;
      const tabs = snapshot.tabs.filter(
        (tab) => tab.workspace_id === workspaceId,
      );
      const paneIds = new Set<string>();
      for (const tab of tabs) collectPaneIds(tab.pane_layout, paneIds);
      const terminals = new Set(
        snapshot.panes
          .filter(
            (pane) =>
              pane.workspace_id === workspaceId || paneIds.has(pane.pane_id),
          )
          .map((pane) => pane.terminal_id),
      );
      open({
        action,
        workspaceId,
        label,
        tabs: tabs.length,
        terminals: terminals.size,
      });
    },
    view: request && (
      <HerdrSpaceDialog
        request={request}
        onClose={() => open(null)}
        {...options}
      />
    ),
  };
}
