import { invoke, type Channel } from "@tauri-apps/api/core";
import type {
  TerminalEvent,
  TerminalSession,
  TerminalSize,
} from "../../../lib/terminalApi";
import type { HerdrTarget } from "../lib/herdrControlApi";

/** Create the PTY client only after the Herdr module has verified its target. */
export const createHerdrTerminal = (
  projectId: string,
  worktreePath: string | undefined,
  target: HerdrTarget,
  size: TerminalSize,
  events: Channel<TerminalEvent>,
  trace?: import("../../../lib/terminalLayout").TerminalTrace,
) =>
  invoke<TerminalSession>("herdr_terminal_create", {
    ...(trace ? { trace } : {}),
    request: {
      project_id: projectId,
      worktree_path: worktreePath ?? "",
      target,
      size,
    },
    events,
  });

export const moveHerdrCoreTab = (
  session: string,
  workspace_id: string,
  tab_id: string,
  anchor_tab_id: string,
  before: boolean,
) =>
  invoke<void>("herdr_move_core_tab", {
    session,
    action: { workspace_id, tab_id, anchor_tab_id, before },
  });
