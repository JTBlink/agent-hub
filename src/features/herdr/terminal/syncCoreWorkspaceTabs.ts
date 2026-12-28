import type { HerdrSnapshot, HerdrTarget } from "../lib/herdrControlApi";
import { herdrTarget } from "../lib/herdrControlApi";
import { herdrWorkspaceAttachment } from "../lib/herdrWorkspaceTabs";
import { herdrDirectoryKey, isHerdrAppSpace } from "../lib/herdrWorkspaces";
import { sameHerdrPane } from "../../../integrations/herdr/contracts";
import { sharedSpaceTarget } from "../../../lib/terminalTabName";
import type { TerminalTab } from "../../../lib/terminalLayout";
import { isCodexGoal } from "../../../lib/terminalToolbar";
import { attachHerdrWorkspaceTabs } from "./herdrClientTabs";

type Identity = Pick<HerdrTarget, "session" | "pane_id" | "terminal_id">;

// Only shared presentation fields are compared; launch callbacks and prompts stay local.
function presentation(tab: TerminalTab) {
  return JSON.stringify([
    tab.panes,
    tab.layout,
    tab.activePane,
    tab.herdrTab,
    tab.herdrTitle,
    tab.paneAttachments,
  ]);
}

/** Reconcile shared topology without replacing desktop-owned terminals or local selection. */
export function syncCoreWorkspaceTabs(
  tabs: TerminalTab[],
  snapshot: HerdrSnapshot,
  session: string,
  scope: { projectId: string; path: string; workspaceId?: string },
  owned: Record<string, Identity>,
) {
  const key = herdrDirectoryKey(scope.path);
  const panes = snapshot.panes.filter(
    (pane) =>
      isHerdrAppSpace(pane.workspace_id) &&
      !!pane.cwd &&
      herdrDirectoryKey(pane.cwd) === key,
  );
  // Before selection settles, prefer the restored Space over document order.
  const workspace =
    scope.workspaceId ??
    tabs
      .filter(
        (tab) =>
          tab.projectId === scope.projectId && tab.worktreePath === scope.path,
      )
      .map(sharedSpaceTarget)
      .find((target) => target?.session === session)?.workspace_id ??
    panes[0]?.workspace_id;
  const workspacePanes = panes.filter(
    (pane) => pane.workspace_id === workspace,
  );
  let next = tabs;
  if (workspacePanes.length) {
    const request = herdrWorkspaceAttachment(
      { ...snapshot, panes: workspacePanes },
      {
        project_id: scope.projectId,
        path: scope.path,
        target: herdrTarget(session, workspacePanes[0]),
      },
    );
    next = attachHerdrWorkspaceTabs(
      next,
      request,
      request.workspaceTabs,
      (values, opened) => {
        const published = workspacePanes.find((pane) =>
          sameHerdrPane(pane, opened.target),
        );
        for (const tab of values) {
          if (
            tab.projectId !== scope.projectId ||
            tab.worktreePath !== scope.path
          )
            continue;
          const pane = tab.panes.find(
            (id) =>
              owned[id]?.session === session &&
              sameHerdrPane(owned[id], opened.target),
          );
          if (pane) return { tab, pane };
          const launch = tab.quickLaunch;
          // A fresh goal publishes its tab while Codex is still starting.
          // Its per-run shortcut ID ties that publication to the original client.
          if (
            published?.desktop_owned &&
            launch?.kind === "agent" &&
            isCodexGoal(launch.agent, launch.prompt) &&
            launch.core_session === session &&
            launch.shortcut_id === published.desktop_shortcut_id &&
            launch.shortcut_id === tab.id
          )
            return { tab, pane: tab.panes[0] };
        }
      },
    ).tabs;
  }
  next = orderCoreTabs(next, snapshot, session, scope);
  const previous = new Map(tabs.map((tab) => [tab.id, tab]));
  next = next.map((tab) => {
    const prior = previous.get(tab.id);
    if (!prior) return tab;
    if (
      tab.panes.includes(prior.activePane) &&
      tab.activePane !== prior.activePane
    )
      tab = { ...tab, activePane: prior.activePane };
    return presentation(tab) === presentation(prior) ? prior : tab;
  });
  return next.length === tabs.length && next.every((tab, i) => tab === tabs[i])
    ? tabs
    : next;
}

function orderCoreTabs(
  tabs: TerminalTab[],
  snapshot: HerdrSnapshot,
  session: string,
  scope: { projectId: string; path: string },
) {
  const documentOrder = new Map<string, number>();
  for (const shared of snapshot.tabs) {
    const tab = tabs.find(
      (tab) =>
        tab.projectId === scope.projectId &&
        tab.worktreePath === scope.path &&
        ((tab.herdrTab?.session === session &&
          tab.herdrTab.workspace_id === shared.workspace_id &&
          tab.herdrTab.tab_id === shared.tab_id) ||
          Object.values(tab.paneAttachments ?? {}).some(
            (item) =>
              item.target.session === session &&
              item.target.workspace_id === shared.workspace_id &&
              item.tab_id === shared.tab_id,
          )),
    );
    if (tab && !documentOrder.has(tab.id))
      documentOrder.set(tab.id, documentOrder.size);
  }
  const ordered = tabs
    .filter((tab) => documentOrder.has(tab.id))
    .sort(
      (left, right) =>
        documentOrder.get(left.id)! - documentOrder.get(right.id)!,
    );
  let index = 0;
  return tabs.map((tab) =>
    documentOrder.has(tab.id) ? ordered[index++] : tab,
  );
}
