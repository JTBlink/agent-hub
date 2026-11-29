import { Channel, invoke } from "@tauri-apps/api/core";

/** All AgentHub Herdr entry points share the native default session. */
export const DEFAULT_HERDR_SESSION = "default";

import type {
  HerdrSessionInfo,
  HerdrPane,
  HerdrSnapshot,
  HerdrTarget,
  HerdrOpenedWorkspace,
  HerdrAction,
  HerdrActionResult,
  HerdrNewAgent,
} from "../../../integrations/herdr/contracts";
export type {
  HerdrSessionInfo,
  HerdrWorkspace,
  HerdrPane,
  HerdrSnapshot,
  HerdrTarget,
  HerdrOpenedWorkspace,
  HerdrAction,
  HerdrActionResult,
  HerdrNewAgent,
} from "../../../integrations/herdr/contracts";

export const getHerdrInventory = () =>
  invoke<{
    installed: boolean;
    core?: boolean;
    legacy_tui?: boolean;
    sessions: HerdrSessionInfo[];
  }>("herdr_inventory");

export const syncLegacyHerdrWorkspaces = () =>
  invoke<{
    sessions: number;
    imported: number;
    merged: number;
    tabs: number;
    skipped: number;
  }>("herdr_sync_legacy_workspaces");

export const getHerdrSnapshot = (session: string) =>
  invoke<HerdrSnapshot>("herdr_snapshot", { session });

/** Explicit worktree scan; ordinary snapshot polling stays read-only. */
export const refreshHerdrWorktrees = (session: string) =>
  invoke<HerdrSnapshot>("herdr_snapshot", { session, refreshWorktrees: true });
export const openHerdrWorkspace = (
  session: string,
  workspaceId: string,
  paneId?: string,
) =>
  invoke<HerdrOpenedWorkspace>("herdr_open", { session, workspaceId, paneId });
export const ensureHerdrWorkspace = (
  session: string,
  projectId: string,
  worktreePath?: string,
  parentWorkspaceId?: string,
) =>
  invoke<HerdrOpenedWorkspace>("herdr_ensure", {
    session,
    projectId,
    worktreePath,
    parentWorkspaceId,
  });
export type HerdrSpaceAction =
  | { action: "create"; project_id: string; path?: string; name: string }
  | { action: "rename"; workspace_id: string; name: string }
  | { action: "move"; workspace_id: string; over_workspace_id: string }
  | { action: "close"; workspace_id: string; confirmed: true };

export const manageHerdrSpace = (input: HerdrSpaceAction) =>
  invoke<HerdrOpenedWorkspace | null>("herdr_manage_space", { input });

export const runHerdrAction = (
  target: HerdrTarget,
  action: HerdrAction,
  text?: string,
) => invoke<HerdrActionResult>("herdr_action", { target, action, text });
export const startHerdrAgent = (
  target: HerdrTarget,
  input: HerdrNewAgent,
  onCreated?: (target: HerdrTarget) => void,
) => {
  const created = new Channel<HerdrTarget>(onCreated);
  return invoke<{ target: HerdrTarget; warning: string | null }>(
    "herdr_start_agent",
    {
      target,
      input,
      created,
    },
  );
};
export function herdrTarget(session: string, pane: HerdrPane): HerdrTarget {
  return {
    session,
    workspace_id: pane.workspace_id,
    pane_id: pane.pane_id,
    terminal_id: pane.terminal_id,
    revision: pane.revision,
    agent_session: pane.agent_session,
  };
}

export { parseHerdrNavigation as herdrNavigation } from "../../../integrations/herdr/contracts";

export function herdrState(value: string) {
  return ["idle", "working", "blocked", "done"].includes(value)
    ? value
    : "unknown";
}

export const getHerdrSidebarKeys = () => invoke<string>("herdr_sidebar_keys");

export const deleteHerdrSession = (session: string) =>
  invoke<void>("herdr_delete_session", { session });

export const restartHerdrSession = (session: string) =>
  invoke<void>("herdr_restart_session", { session });

export const prepareHerdrSession = () =>
  invoke<string>("herdr_prepare_session");

export const deleteHerdrWorktree = (
  session: string,
  projectId: string,
  path: string,
  workspaceId?: string,
) =>
  invoke<void>("herdr_delete_worktree", {
    input: { session, projectId, path, workspaceId },
  });
