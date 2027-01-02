import type { DevelopmentLaunch } from "./developmentPreview";
import { Channel, invoke } from "@tauri-apps/api/core";
import { herdrEnabled, createHerdrTerminal } from "@app/herdr";
import type { HerdrAgent } from "@app/herdr";
import type { HerdrTarget } from "@app/herdr";

export interface TerminalSize {
  rows: number;
  cols: number;
}
export interface TerminalDisplay {
  fg?: string;
  bg?: string;
  cursor?: string;
}
export interface TerminalSession {
  id: string;
  project_id: string;
  cwd: string;
  exited: boolean;
  core_terminal?: {
    workspace_id?: string;
    session: string;
    pane_id: string;
    terminal_id: string;
    launch_warning?: string;
  };
}
export type TerminalEvent =
  | { kind: "output"; seq: number; data: string }
  | { kind: "herdr_activity"; active: boolean }
  | { kind: "exit"; code: number }
  | { kind: "error"; message: string };

export type TerminalQuickLaunch =
  | {
      kind: "agent";
      agent: HerdrAgent;
      scheme_id?: string;
      core_session?: string;
      sidebar_agent?: true;
      source_pane?: Pick<HerdrTarget, "pane_id" | "terminal_id">;
      prompt?: string;
      handoff_cwd?: string;
      shortcut_id?: string;
      tab_title?: string;
    }
  | { kind: "command"; command: string };

const closingTerminals = new Set<Promise<void>>();

export async function createTerminal(
  projectId: string,
  size: TerminalSize,
  onEvent: (event: TerminalEvent) => void,
  worktreePath?: string,
  agent?: HerdrAgent,
  herdrTarget?: HerdrTarget,
  scriptPath?: string,
  development?: DevelopmentLaunch,
  nativePrompt?: string,
  nativeAgent = false,
  schemeId?: string,
  display?: TerminalDisplay,
  agentCoreSession?: string,
  quickLaunch?: TerminalQuickLaunch,
  trace?: import("./terminalLayout").TerminalTrace,
) {
  // A tab can be closed and replaced before its PTY close IPC has completed.
  await Promise.all(closingTerminals);
  const events = new Channel<TerminalEvent>();
  events.onmessage = onEvent;
  if (herdrEnabled && herdrTarget)
    return createHerdrTerminal(
      projectId,
      worktreePath,
      herdrTarget,
      size,
      events,
      trace,
    );
  return invoke<TerminalSession>("terminal_create", {
    projectId,
    worktreePath,
    size,
    events,
    ...(trace ? { trace } : {}),
    ...(display ? { display } : {}),
    ...(quickLaunch
      ? { launch: quickLaunch }
      : agent && (nativeAgent || nativePrompt !== undefined)
        ? {
            launch: {
              kind: "native_agent",
              agent,
              prompt: nativePrompt ?? "",
              ...(schemeId ? { scheme_id: schemeId } : {}),
            },
          }
        : agent
          ? {
              launch: {
                kind: "agent",
                agent,
                ...(agentCoreSession ? { core_session: agentCoreSession } : {}),
                ...(schemeId ? { scheme_id: schemeId } : {}),
              },
            }
          : scriptPath
            ? { launch: { kind: "script", path: scriptPath } }
            : development
              ? { launch: { kind: "development", launch: development } }
              : {}),
  });
}
export const writeTerminal = (id: string, data: string) =>
  invoke<void>("terminal_write", { id, data });
export type TerminalClipboard =
  { kind: "text"; text: string } | { kind: "image" };
export const readTerminalClipboard = () =>
  invoke<TerminalClipboard>("terminal_read_clipboard");
export const submitTerminalAgentPrompt = (id: string, prompt: string) =>
  invoke<void>("terminal_agent_prompt", { id, prompt });
export const quickLaunchInPane = (
  id: string,
  launch: TerminalQuickLaunch,
  projectId: string | undefined,
  target: HerdrTarget | undefined,
) =>
  invoke<boolean>("terminal_quick_launch_in_pane", {
    id,
    request: {
      launch,
      project_id: projectId,
      target,
    },
  });
export const resizeTerminal = (id: string, size: TerminalSize) =>
  invoke<void>("terminal_resize", { id, size });
export const ackTerminal = (id: string, seq: number) =>
  invoke<void>("terminal_ack", { id, seq });
export function closeTerminal(id: string, preserveCore = false) {
  const closing = invoke<void>(
    "terminal_close",
    preserveCore ? { id, preserveCore } : { id },
  );
  closingTerminals.add(closing);
  void closing.then(
    () => closingTerminals.delete(closing),
    () => closingTerminals.delete(closing),
  );
  return closing;
}
export const listTerminals = () => invoke<TerminalSession[]>("terminal_list");

export interface AutomationTerminalLaunch {
  id: string;
  title: string;
}

export const pendingAutomationTerminals = () =>
  invoke<AutomationTerminalLaunch[]>("terminal_automation_pending");

export async function createAutomationTerminal(
  id: string,
  size: TerminalSize,
  onEvent: (event: TerminalEvent) => void,
) {
  await Promise.all(closingTerminals);
  const events = new Channel<TerminalEvent>(onEvent);
  return invoke<TerminalSession>("terminal_automation_create", {
    id,
    size,
    events,
  });
}

export interface TerminalLaunchState {
  ready: boolean;
  revision: number;
  herdr_active: boolean;
}
export const terminalLaunchState = (id: string) =>
  invoke<TerminalLaunchState>("terminal_launch_state", { id });
export const resolveTerminalProject = (
  projectId: string,
  worktreePath?: string,
) => invoke<string>("terminal_project_directory", { projectId, worktreePath });

export const terminalHandoffPath = (id: string) =>
  invoke<{ path: string; cwd: string } | null>("terminal_handoff_path", { id });

/** Only the public turns of this window's live HC viewer. */
export const readPaneSession = (id: string, tool: string, cursor?: string) =>
  invoke<
    import("../features/agent-team/sessionTimeline").SessionSnapshot | null
  >("terminal_chat_session", { id, tool, cursor });
