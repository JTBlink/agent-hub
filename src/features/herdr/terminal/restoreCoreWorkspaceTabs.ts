import {
  DEFAULT_HERDR_SESSION,
  getHerdrSnapshot,
  herdrTarget,
  type HerdrSnapshot,
} from "../lib/herdrControlApi";
import { herdrWorkspaceAttachment } from "../lib/herdrWorkspaceTabs";
import { herdrDirectoryKey, isHerdrAppSpace } from "../lib/herdrWorkspaces";
import {
  isHerdrCoreTarget,
  sameHerdrPane,
  type HerdrOpenedWorkspace,
} from "../../../integrations/herdr/contracts";
import { attachHerdrWorkspaceTabs } from "./herdrClientTabs";

/** Resume existing Core tabs before restoring plain shells from the local layout. */
export async function restoreCoreWorkspaceTabs(
  projectId: string,
  path: string,
  saved?: HerdrOpenedWorkspace,
  paneLimit?: number,
) {
  const session = isHerdrCoreTarget(saved?.target)
    ? saved!.target.session
    : DEFAULT_HERDR_SESSION;
  const snapshot = await getHerdrSnapshot(session, {
    sharePending: true,
  }).catch(() => undefined);
  return coreWorkspaceTabs(
    snapshot,
    session,
    projectId,
    path,
    saved,
    paneLimit,
  );
}

export function coreWorkspaceTabs(
  snapshot: HerdrSnapshot | undefined,
  session: string,
  projectId: string,
  path: string,
  saved?: HerdrOpenedWorkspace,
  paneLimit?: number,
) {
  const key = herdrDirectoryKey(path);
  const eligible = snapshot?.panes?.filter(
    (pane) =>
      isHerdrAppSpace(pane.workspace_id) &&
      !!pane.cwd &&
      herdrDirectoryKey(pane.cwd) === key,
  );
  const pane =
    eligible?.find(
      (item) =>
        item.workspace_id === saved?.target.workspace_id &&
        sameHerdrPane(item, saved.target),
    ) ??
    eligible?.find(
      (item) => item.workspace_id === saved?.target.workspace_id,
    ) ??
    eligible?.[0];
  if (!snapshot || !pane) return;
  const { workspaceTabs, ...opened } = herdrWorkspaceAttachment(snapshot, {
    project_id: projectId,
    path,
    target: herdrTarget(session, pane),
  });
  return attachHerdrWorkspaceTabs(
    [],
    opened,
    workspaceTabs,
    () => undefined,
    undefined,
    undefined,
    paneLimit,
  );
}
