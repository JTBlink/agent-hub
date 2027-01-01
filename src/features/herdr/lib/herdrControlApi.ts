import { Channel, invoke } from "@tauri-apps/api/core";

/** Ordinary terminals and automatic project following use the default HC session. */
export const DEFAULT_HERDR_SESSION = "default";

import { HERDR_CORE_VERSION } from "../../../integrations/herdr/contracts";
import type {
  HerdrAttentionKind,
  HerdrSessionInfo,
  HerdrSnapshot,
  HerdrTarget,
  HerdrOpenedWorkspace,
  HerdrAction,
  HerdrActionResult,
  HerdrPaneLookup,
  HerdrStartedAgent,
  StartHerdrAgent,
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
    local_hostname?: string;
    installed: boolean;
    core?: boolean;
    core_installed?: boolean;
    legacy_tui?: boolean;
    sessions: HerdrSessionInfo[];
  }>("herdr_inventory");

export const syncLegacyHerdrWorkspaces = (session?: string) =>
  invoke<{
    sessions: number;
    imported: number;
    merged: number;
    tabs: number;
    skipped: number;
    unavailable_sessions: number;
    attached_tabs: number;
    stopped_sessions: number;
    closed_panes: number;
    restored_spaces: number;
    pending_tabs: number;
  }>("herdr_sync_legacy_workspaces", { session });

const pendingSnapshots = new Map<string, Promise<HerdrSnapshot>>();

/** Passive readers can share a request; reads after mutations start a new one. */
export function getHerdrSnapshot(
  session: string,
  {
    sharePending = false,
    watched = false,
  }: {
    sharePending?: boolean;
    /** Read terminals from the Core's event stream instead of listing them. */
    watched?: boolean;
  } = {},
) {
  const pending = pendingSnapshots.get(session);
  if (sharePending && pending) return pending;
  const request = invoke<HerdrSnapshot>(
    "herdr_snapshot",
    watched ? { session, watched } : { session },
  ).finally(() => {
    if (pendingSnapshots.get(session) === request)
      pendingSnapshots.delete(session);
  });
  pendingSnapshots.set(session, request);
  return request;
}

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
  | { action: "organize"; groups: string[][] }
  | { action: "create"; project_id: string; path?: string; name: string }
  | { action: "rename"; workspace_id: string; name: string }
  | { action: "move"; workspace_id: string; over_workspace_id: string }
  | { action: "close"; workspace_id: string; confirmed: true };

export const manageHerdrSpace = (input: HerdrSpaceAction, session?: string) =>
  invoke<HerdrOpenedWorkspace | null>("herdr_manage_space", { input, session });

/**
 * Send-time identity check, much cheaper than a snapshot on Herdr Core. The
 * backend only returns the same live terminal incarnation, so callers compare
 * the Agent, turn and directory but not the pane identity again.
 */
export async function lookupHerdrPane({
  session,
  pane_id,
  terminal_id,
}: Pick<HerdrTarget, "session" | "pane_id" | "terminal_id">) {
  const { version, pane } = await invoke<HerdrPaneLookup>("herdr_lookup_pane", {
    target: { session, pane_id, terminal_id },
  });
  return { core: version === HERDR_CORE_VERSION, pane };
}
export const runHerdrAction = (
  target: HerdrTarget,
  action: HerdrAction,
  text?: string,
) => invoke<HerdrActionResult>("herdr_action", { target, action, text });
export const startHerdrAgent: StartHerdrAgent = (target, input, onCreated) => {
  const created = new Channel<HerdrTarget>(onCreated);
  return invoke<HerdrStartedAgent>("herdr_start_agent", {
    target,
    input,
    created,
  });
};
export { herdrTarget } from "../../../integrations/herdr/contracts";

export { parseHerdrNavigation as herdrNavigation } from "../../../integrations/herdr/contracts";

export function herdrState(value: string, attention?: HerdrAttentionKind) {
  switch (value) {
    case "blocked":
      return attention ?? value;
    case "idle":
    case "working":
    case "done":
      return value;
    default:
      return "unknown";
  }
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
