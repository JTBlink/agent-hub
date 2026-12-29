import { Channel, invoke } from "@tauri-apps/api/core";
import type { HerdrAttentionKind } from "../../../integrations/herdr/contracts";
import type { TerminalPaneLayout } from "../../../lib/terminalPaneLayout";
import type {
  TerminalEvent,
  TerminalSession,
  TerminalSize,
} from "../../../lib/terminalApi";

export interface MachineRef {
  id: string;
  name: string;
  session: string | null;
}

export interface Machine extends MachineRef {
  state: string;
  target: string;
  version: string;
  why: string | null;
  keeps_running_after_logout: boolean | null;
  temporary: boolean;
}

export interface MachineInput {
  target: string;
  name?: string;
  session?: string;
  install?: boolean;
}

export interface SshHost {
  alias: string;
  hostname: string | null;
  user: string | null;
  port: number | null;
  identity: string | null;
  connection_key?: string | null;
}

type Add = { action: "add"; input: MachineInput };

type Manage =
  | Add
  | { action: "rename"; machine: MachineRef; name: string }
  | { action: "reconnect" | "update"; machine: MachineRef }
  | { action: "remove"; machine: MachineRef; confirmed: true };

export type Interactive = Add | { action: "login"; machine: MachineRef };

export interface RemotePane {
  address: string;
  identity: string;
  name: string;
  cwd: string;
  app: string | null;
  title?: string | null;
  status: string | null;
  /** The status after Herdr's shared seen rule; absent when no client shares one. */
  display_status?: string | null;
  turn?: number;
  status_ms?: number | null;
  attention_kind?: HerdrAttentionKind;
  pinned?: boolean;
  /** The toolbar shortcut that started this terminal and reuses it. */
  shortcut?: string;
}

export interface RemoteTab {
  id: string;
  name: string;
  panes: RemotePane[];
  layout: TerminalPaneLayout | null;
}

export interface RemoteSpace {
  id: string;
  name: string;
  folder: string;
  presentation?: {
    directory: string;
    repository: {
      checkout: string;
      common: string;
      linked: boolean;
      branch: string | null;
      ahead: number;
      behind: number;
    } | null;
  } | null;
  tabs: RemoteTab[];
}

export interface RemoteSnapshot {
  machine: Machine;
  spaces: RemoteSpace[];
}

export interface PaneRef {
  space: string;
  tab: string;
  address: string;
  identity: string;
}

export type Placement =
  | { placement: "space"; name: string; directory: string }
  | { placement: "tab"; space: string; after?: string; anchor?: PaneRef }
  | {
      placement: "split";
      anchor: PaneRef;
      direction: "horizontal" | "vertical";
    };

export interface AgentSelection {
  agent: string;
  scheme?: string;
  prompt?: string;
}

export interface AgentPreview {
  argv: string[];
  directory: string;
}

export interface SpawnRequest {
  token: string;
  destination: Placement;
  agent?: AgentPreview & { selection: AgentSelection };
  /** Marks the terminal as this toolbar shortcut's own. */
  shortcut?: string;
  /** Typed into the new shell once it is placed. */
  command?: string;
  /** Where the command's shell starts, instead of the workspace's folder. */
  directory?: string;
}

export type SpawnOutcome =
  | {
      status: "created";
      space: string;
      tab: string;
      address: string;
      warning?: string;
    }
  | { status: "uncertain"; message: string };

export const listMachines = (session: string) =>
  invoke<Machine[]>("herdr_machines", { session });

export interface MachineIdentity {
  hostname: string | null;
  ip_addresses: string[];
  ip_kinds?: Partial<
    Record<string, "wired" | "wifi" | "docker" | "virtual" | "vpn">
  >;
  os: string;
  arch: string | null;
}

export const machineIdentity = (session: string, machine: MachineRef | null) =>
  invoke<MachineIdentity>("herdr_machine_identity", { session, machine });

export const manageMachine = (session: string, action: Manage) =>
  invoke<Machine[]>("herdr_machine_manage", { session, action });

export const machineConfigPath = (session: string) =>
  invoke<string | null>("herdr_machine_config_path", { session });

export const machineDestinations = (session: string) =>
  invoke<{ name: string; target: string; session: string | null }[]>(
    "herdr_machine_destinations",
    { session },
  );
export const sshHosts = () => invoke<SshHost[]>("herdr_machine_ssh_hosts");

export const remoteSnapshot = (
  session: string,
  machine: MachineRef,
  focus?: { space?: string; tab?: string; pane?: string },
  /** Read terminals from the Core's event stream instead of listing them. */
  watched?: boolean,
) =>
  invoke<RemoteSnapshot>("herdr_remote_snapshot", {
    session,
    machine,
    focus,
    watched,
  });

export const spawnRemote = (
  session: string,
  machine: MachineRef,
  request: SpawnRequest,
  recoverOnly: boolean,
) =>
  invoke<SpawnOutcome>("herdr_remote_spawn", {
    session,
    machine,
    request,
    recoverOnly,
  });

export const previewRemoteAgent = (
  session: string,
  machine: MachineRef,
  destination: Placement,
  selection: AgentSelection,
) =>
  invoke<AgentPreview>("herdr_remote_agent_preview", {
    session,
    machine,
    destination,
    selection,
  });

export const stopRemote = (
  session: string,
  machine: MachineRef,
  pane: PaneRef,
) =>
  invoke<void>("herdr_remote_stop", {
    session,
    machine,
    pane,
    confirmed: true,
  });

export const pinRemote = (
  session: string,
  machine: MachineRef,
  pane: Pick<PaneRef, "address" | "identity">,
  pinned: boolean,
) => invoke<void>("herdr_remote_pin", { session, machine, ...pane, pinned });

export const markRemoteSeen = (
  session: string,
  machine: MachineRef,
  pane: Pick<PaneRef, "address" | "identity">,
  turn: number,
) =>
  invoke<void>("herdr_remote_mark_seen", { session, machine, ...pane, turn });

/**
 * `prompt` may reach a working Agent; `dedicated` waits for its turn to end;
 * `fresh` starts a new Codex chat first; `command` needs a shell at its prompt.
 */
export type RemoteSendKind = "prompt" | "dedicated" | "fresh" | "command";

/** Resolves to false when a command found no shell at its prompt. */
export const sendRemote = (
  session: string,
  machine: MachineRef,
  pane: Pick<PaneRef, "address" | "identity"> & Pick<RemotePane, "app">,
  kind: RemoteSendKind,
  text: string,
) =>
  invoke<boolean>("herdr_remote_send", {
    session,
    machine,
    address: pane.address,
    identity: pane.identity,
    kind:
      kind === "prompt" || kind === "dedicated" ? { [kind]: pane.app } : kind,
    text,
  });

/** Resolves to false when the terminal is not a shell that can start the Agent. */
export const startRemoteInPane = (
  session: string,
  machine: MachineRef,
  pane: Pick<PaneRef, "address" | "identity">,
  selection: AgentSelection,
) =>
  invoke<boolean>("herdr_remote_send", {
    session,
    machine,
    address: pane.address,
    identity: pane.identity,
    kind: { start: selection },
    text: "",
  });

export const remoteViewer = (
  session: string,
  machine: MachineRef,
  pane: PaneRef,
  size: TerminalSize,
  onEvent: (event: TerminalEvent) => void,
) =>
  invoke<TerminalSession>("herdr_remote_attach", {
    session,
    machine,
    pane,
    size,
    events: new Channel<TerminalEvent>(onEvent),
  });

export const machineTerminal = (
  session: string,
  action: Interactive,
  size: TerminalSize,
  onEvent: (event: TerminalEvent) => void,
) =>
  invoke<TerminalSession>("herdr_machine_terminal", {
    session,
    action,
    size,
    events: new Channel<TerminalEvent>(onEvent),
  });

export type RemoteSpaceAction =
  | { action: "rename"; space: string; name: string }
  | { action: "close"; space: string; confirmed: true };

/** Resolves to terminals a completed close could not stop. */
export const manageRemoteSpace = (
  session: string,
  machine: MachineRef,
  action: RemoteSpaceAction,
) =>
  invoke<string[]>("herdr_remote_manage_space", { session, machine, action });

export const moveRemoteTab = (
  session: string,
  machine: MachineRef,
  action: { space: string; tab: string; anchor: string; before: boolean },
) => invoke<void>("herdr_remote_move_tab", { session, machine, action });
