import { worktreeDirectoryName } from "../../../lib/worktreeApi";
import type { HerdrWorkspace } from "../lib/herdrControlApi";
import type { RemoteSpace, RemoteTab } from "./api";
import { standaloneSpace } from "./navigation";

type SpaceLabels = { standalone: string; unnamed: string };

export function remoteSpacePresentation(
  space: RemoteSpace,
  labels: SpaceLabels,
) {
  const directory =
    space.presentation?.directory ||
    space.tabs[0]?.panes[0]?.cwd ||
    space.folder;
  const repository = space.presentation?.repository;
  const namePath = repository?.checkout || directory;
  const label =
    space.id === standaloneSpace
      ? labels.standalone
      : space.name.trim() ||
        (namePath ? worktreeDirectoryName(namePath) : labels.unnamed);
  return { directory, label, repository };
}

export function remoteWorkspaceRow(
  space: RemoteSpace,
  id: string,
  labels: SpaceLabels,
): HerdrWorkspace {
  const { directory, label, repository } = remoteSpacePresentation(
    space,
    labels,
  );
  return {
    workspace_id: id,
    active_tab_id: space.tabs[0]?.id ?? "",
    directory: directory || null,
    label,
    branch: repository?.branch ?? null,
    detached: !!repository && !repository.branch,
    ahead: repository?.ahead,
    behind: repository?.behind,
    worktree: repository
      ? {
          checkout_path: repository.checkout,
          repo_key: repository.common,
          is_linked_worktree: repository.linked,
        }
      : undefined,
  };
}

export function remoteTabTitle(tab: RemoteTab) {
  return tab.name.trim() || tab.panes[0]?.name;
}

export function remoteAgentKind(app: string | null) {
  return app === "claude-code" ? "claude" : (app ?? undefined);
}
