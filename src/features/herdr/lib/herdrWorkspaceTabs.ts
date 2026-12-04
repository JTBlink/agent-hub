import {
  herdrTarget,
  type HerdrOpenedWorkspace,
  type HerdrSnapshot,
} from "./herdrControlApi";
import {
  sameHerdrPane,
  type HerdrNavigationRequest,
} from "../../../integrations/herdr/contracts";
import { herdrDirectoryKey, isHerdrAppSpace } from "./herdrWorkspaces";

function liveHerdrTabs(
  snapshot: HerdrSnapshot | null,
  workspaceId: string | undefined,
) {
  if (!snapshot || !workspaceId || !isHerdrAppSpace(workspaceId)) return [];
  const panesByTab = new Map<string, HerdrSnapshot["panes"]>();
  for (const pane of snapshot.panes) {
    if (pane.workspace_id !== workspaceId) continue;
    const panes = panesByTab.get(pane.tab_id) ?? [];
    panes.push(pane);
    panesByTab.set(pane.tab_id, panes);
  }
  return snapshot.tabs.flatMap((tab) => {
    const panes = panesByTab.get(tab.tab_id);
    return tab.workspace_id === workspaceId && panes?.length
      ? [{ ...tab, panes }]
      : [];
  });
}

export function herdrWorkspaceAttachment(
  snapshot: HerdrSnapshot | null,
  opened: HerdrOpenedWorkspace,
): HerdrNavigationRequest {
  const tabs = liveHerdrTabs(snapshot, opened.target.workspace_id);
  const selected = tabs.find((tab) =>
    tab.panes.some((pane) => sameHerdrPane(pane, opened.target)),
  );
  const pane = selected?.panes.find((pane) =>
    sameHerdrPane(pane, opened.target),
  );
  if (!selected || !pane) return opened;
  const attachment = {
    ...opened,
    tab_id: selected.tab_id,
    title: selected.label,
    pane_title: pane.pane_title ?? undefined,
    pane_layout: selected.pane_layout,
  };
  const path = herdrDirectoryKey(opened.path);
  const workspaceTabs = tabs.flatMap((tab) =>
    tab.panes.flatMap((pane) => {
      if (sameHerdrPane(pane, opened.target)) return [attachment];
      if (!pane.cwd || herdrDirectoryKey(pane.cwd) !== path) return [];
      return [
        {
          ...opened,
          tab_id: tab.tab_id,
          title: tab.label,
          pane_title: pane.pane_title ?? undefined,
          pane_layout: tab.pane_layout,
          target: herdrTarget(opened.target.session, pane),
        },
      ];
    }),
  );
  return { ...attachment, workspaceTabs };
}
