import { worktreeDirectoryName } from "../../../lib/worktreeApi";
import type { RemoteSpace, RemoteTab } from "./api";
import { standaloneSpace } from "./navigation";

export function remoteSpaceLabel(
  space: RemoteSpace,
  labels: { standalone: string; unnamed: string },
) {
  if (space.id === standaloneSpace) return labels.standalone;
  return (
    space.name.trim() ||
    (space.folder ? worktreeDirectoryName(space.folder) : "") ||
    labels.unnamed
  );
}

export function remoteTabTitle(tab: RemoteTab) {
  return tab.name.trim() || tab.panes[0]?.name;
}

export function remoteAgentKind(app: string | null) {
  return app === "claude-code" ? "claude" : (app ?? undefined);
}
