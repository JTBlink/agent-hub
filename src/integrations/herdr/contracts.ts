import { isAppError } from "../../lib/error";

/** Shared wire contracts for optional workspace integrations and saved layouts. */
export const HERDR_CORE_VERSION = "herdr-core";
export const HERDR_AGENT_IDLE = "idle";
export const HERDR_AGENT_WORKING = "working";
export const HERDR_AGENT_BLOCKED = "blocked";
export const HERDR_AGENT_DONE = "done";
export const HERDR_MARK_SEEN = "mark_seen";
const STARTUP_UNSETTLED = "is still starting: its output has not settled";

export interface HerdrSessionInfo {
  name: string;
  running: boolean;
  default: boolean;
  backend?: "core" | "tui";
  label?: string;
}
export interface HerdrWorkspace {
  workspace_id: string;
  label: string;
  active_tab_id: string;
  directory: string | null;
  branch: string | null;
  head?: string | null;
  detached?: boolean;
  ahead?: number | null;
  behind?: number | null;
  repository_icon?: "github" | "gitlab" | "git" | null;
  worktree?: {
    repo_key: string;
    is_linked_worktree: boolean;
    checkout_path: string;
  } | null;
}
export type HerdrAttentionKind = "permission" | "question" | "auth" | "error";

export interface HerdrPane {
  pane_id: string;
  workspace_id: string;
  tab_id: string;
  terminal_id: string;
  cwd: string | null;
  focused: boolean;
  revision: number;
  agent_status: string;
  attention_kind?: HerdrAttentionKind;
  agent: string | null;
  program?: string | null;
  name: string | null;
  title?: string | null;
  pane_title?: string | null;
  display_status?: string | null;
  pinned?: boolean;
  desktop_owned?: boolean;
  desktop_shortcut_id?: string;
  status_ms?: number | null;
  agent_session: unknown;
}
export interface HerdrSnapshot {
  version: string;
  workspaces: HerdrWorkspace[];
  tabs: {
    tab_id: string;
    workspace_id: string;
    label: string;
    pane_layout?: unknown;
  }[];
  panes: HerdrPane[];
  agents: HerdrPane[];
  layouts?: { tab_id: string; zoomed: boolean }[];
}
export interface HerdrTarget {
  session: string;
  workspace_id: string;
  pane_id: string;
  terminal_id: string;
  revision: number;
  agent_session: unknown;
}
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

export function isHerdrAppSpace(id: string) {
  return id.startsWith("hc:space/");
}

export function isHerdrCoreTarget(target?: HerdrTarget): boolean {
  return target?.pane_id.startsWith("hc:") ?? false;
}

// HC rejects this exact send before typing anything. Other failures can
// follow dispatch, including a lost reply, so keep their delivery receipt.
export function herdrRefusedStartupSend(error: unknown, target: HerdrTarget) {
  const address = /^hc:(t[a-z0-9]+)$/.exec(target.pane_id)?.[1];
  return (
    !!address &&
    isAppError(error) &&
    error.kind === "io" &&
    error.message === `${address} ${STARTUP_UNSETTLED}`
  );
}

export function herdrDirectoryKey(path?: string | null): string | undefined {
  return path?.replace(/\\/g, "/").replace(/\/+$/, "");
}

/** Which local HC sessions hold each registered project open. */
export interface HerdrProjectMembership {
  /** Undefined when the side panel's local session has no confirmed membership. */
  inCurrent(path: string): boolean | undefined;
  /** Those of `checkouts` the side panel's session has open; undefined when unconfirmed. */
  openCheckouts(checkouts: readonly string[]): ReadonlySet<string> | undefined;
}

export function isHerdrTuiTarget(target?: HerdrTarget): boolean {
  return !!target?.session.startsWith("tui:") && !isHerdrCoreTarget(target);
}

type PaneIdentity = Pick<HerdrTarget, "pane_id" | "terminal_id">;

/** Core may use the same incarnation identity for multiple pane addresses. */
export function sameHerdrPane(
  left: PaneIdentity,
  right: PaneIdentity,
): boolean {
  return (
    left.pane_id === right.pane_id && left.terminal_id === right.terminal_id
  );
}

export interface HerdrOpenedWorkspace {
  project_id: string;
  path: string;
  target: HerdrTarget;
  tab_id?: string;
  title?: string;
  pane_title?: string;
  pane_layout?: unknown;
}
export type HerdrAction =
  | "read"
  | typeof HERDR_MARK_SEEN
  | "pin"
  | "unpin"
  | "prompt"
  | "continue_prompt"
  | "dedicated_prompt"
  | "fresh_codex_prompt"
  | "interrupt"
  | "new_tab"
  | "rename_tab"
  | "split_right"
  | "split_down"
  | "zoom"
  | "close";
/** One pane's live identity, read without building a whole snapshot. */
export interface HerdrPaneLookup {
  version: string;
  pane: HerdrPane;
}

export interface HerdrActionResult {
  output: string | null;
  target: HerdrTarget | null;
}
export interface HerdrNewAgent {
  scheme_id?: string;
  teams?: boolean;
  include_launch_command?: boolean;
  kind: string;
  name: string;
  direction: "right" | "down" | "tab";
  tab_label?: string;
  pane_label?: string;
  prompt: string;
}

export interface HerdrStartedAgent {
  target: HerdrTarget;
  warning: string | null;
  launch_command?: { argv: string[]; prompt_omitted: boolean };
}

export type StartHerdrAgent = (
  target: HerdrTarget,
  input: HerdrNewAgent,
  onCreated?: (target: HerdrTarget) => void,
) => Promise<HerdrStartedAgent>;

export interface HerdrNavigationRequest extends HerdrOpenedWorkspace {
  warning?: string;
  workspaceTabs?: HerdrOpenedWorkspace[];
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
/** Navigation requests are transient; neither commands nor task prompts are restored. */
function parseAttachment(value: unknown): HerdrOpenedWorkspace | null {
  if (
    !record(value) ||
    typeof value.project_id !== "string" ||
    typeof value.path !== "string" ||
    !record(value.target)
  )
    return null;
  const p = value.target;
  if (
    typeof p.session !== "string" ||
    typeof p.workspace_id !== "string" ||
    typeof p.pane_id !== "string" ||
    typeof p.terminal_id !== "string" ||
    typeof p.revision !== "number"
  )
    return null;
  return {
    ...(typeof value.tab_id === "string" ? { tab_id: value.tab_id } : {}),
    ...(record(value.pane_layout) ? { pane_layout: value.pane_layout } : {}),
    ...(typeof value.title === "string" ? { title: value.title } : {}),
    ...(typeof value.pane_title === "string"
      ? { pane_title: value.pane_title }
      : {}),
    project_id: value.project_id,
    path: value.path,
    target: {
      session: p.session,
      workspace_id: p.workspace_id,
      pane_id: p.pane_id,
      terminal_id: p.terminal_id,
      revision: p.revision,
      agent_session: p.agent_session,
    },
  };
}

export function parseHerdrNavigation(
  state: unknown,
): HerdrNavigationRequest | null {
  if (!record(state) || !record(state.herdrAttachment)) return null;
  const value = state.herdrAttachment;
  const opened = parseAttachment(value);
  if (!opened) return null;
  return {
    ...opened,
    ...(typeof value.warning === "string" ? { warning: value.warning } : {}),
    ...(Array.isArray(value.workspaceTabs)
      ? {
          workspaceTabs: value.workspaceTabs
            .map(parseAttachment)
            .filter((tab): tab is HerdrOpenedWorkspace => !!tab),
        }
      : {}),
  };
}

/** Source-scoped remote route IDs. Omit toggle when machine management is disabled. */
export interface RemoteMachinePins {
  ids?: ReadonlySet<string>;
  loading?: boolean;
  error?: string;
  toggle?: (id: string) => Promise<void>;
}

/** Shared workbench machine switcher. All management opens in the Herdr panel. */
export interface HerdrMachineSidebarControlsProps {
  session: string;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onMachinesChanged?: () => void;
}

export interface MachineConnection {
  machine_id: string;
  name: string;
  source: string;
  session: string;
  core_version?: string;
  state: string;
  ssh: { command: string; host: string; user?: string; port?: number };
}
