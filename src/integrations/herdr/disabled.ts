/** The absent integration registers no listeners, timers, background queries or IPC. */
import type { SVGProps } from "react";
import type { AutomationDraft } from "../../lib/tauri";
import type { TerminalTab } from "../../lib/terminalLayout";
import type { AgentDeliveryAdapter } from "../../lib/agentDelivery";
import type {
  HerdrOpenedWorkspace,
  HerdrProjectMembership,
  HerdrTarget,
  StartHerdrAgent,
} from "./contracts";

export * from "./contracts";
export * from "../../lib/terminalAgents";
export const herdrEnabled = false;
export function HerdrStatus(_props: { state: string; compact?: boolean }) {
  void _props;
  return null;
}
export const DEFAULT_HERDR_SESSION = "default";
export const herdrDeliveryAdapter: AgentDeliveryAdapter | undefined = undefined;
export const embeddedWorkspaceAgent = (
  ..._args: unknown[]
): HerdrTarget | undefined => {
  void _args;
  return undefined;
};
export const herdrNavigation = (
  _state: unknown,
): import("./contracts").HerdrNavigationRequest | null => {
  void _state;
  return null;
};
export const getHerdrInventory = async (): Promise<{
  installed: boolean;
  sessions: { name: string; running: boolean; default: boolean }[];
}> => ({ installed: false, sessions: [] });

const unavailable = async (..._args: unknown[]): Promise<never> => {
  void _args;
  throw new Error("This build does not include the Herdr integration");
};
export const createHerdrTerminal = unavailable;
export const moveHerdrCoreTab = unavailable;
export const getHerdrSnapshot: (
  ...args: unknown[]
) => Promise<import("./contracts").HerdrSnapshot> = unavailable;
export const lookupHerdrPane: (...args: unknown[]) => Promise<{
  core: boolean;
  pane: import("./contracts").HerdrPane;
}> = unavailable;
export const runHerdrAction: (
  ...args: unknown[]
) => Promise<import("./contracts").HerdrActionResult> = unavailable;
export const installHerdr = unavailable;
export const ensureHerdrWorkspace: (
  ...args: unknown[]
) => Promise<HerdrOpenedWorkspace> = unavailable;
export const openHerdrWorkspace: (
  ...args: unknown[]
) => Promise<HerdrOpenedWorkspace> = unavailable;
export const startHerdrAgent: StartHerdrAgent = unavailable;
export function useHerdrShortcut(..._args: unknown[]): {
  busy: boolean;
  notice: string;
  update: { has_update: boolean; latest_version: string } | null;
  upgrade: typeof unavailable;
  toggleSidebar: typeof unavailable;
  sidebarOpen?: boolean;
} {
  void _args;
  return {
    busy: false,
    notice: "",
    update: null,
    upgrade: unavailable,
    toggleSidebar: unavailable,
  };
}
export function useHerdrAttachment(..._args: unknown[]) {
  void _args;
}
export const restoreCoreWorkspaceTabs = async (
  ..._args: unknown[]
): Promise<{ tabs: TerminalTab[]; tabId?: string } | undefined> => {
  void _args;
  return undefined;
};
export const coreWorkspaceTabs = (
  ..._args: unknown[]
): { tabs: TerminalTab[]; tabId?: string } | undefined => {
  void _args;
  return undefined;
};
export const syncCoreWorkspaceTabs = (
  tabs: TerminalTab[],
  ..._args: unknown[]
) => {
  void _args;
  return tabs;
};
export function useHerdrWorkspaceSelection() {
  return () => false;
}
export function useHerdrProjectSessions(_projectPaths?: readonly string[]): {
  sessions?: HerdrProjectMembership;
  refresh?: () => void;
} {
  void _projectPaths;
  return {};
}
export function SidebarHerdr(_props: { active: boolean }) {
  void _props;
  return null;
}
export function HerdrIcon(_props: SVGProps<SVGSVGElement>) {
  void _props;
  return null;
}
export function AutomationHerdrFields(_props: {
  draft: AutomationDraft;
  disabled: boolean;
  onChange: (value: Partial<AutomationDraft>) => void;
}) {
  void _props;
  return null;
}
export function HerdrTerminalTools(_props: {
  renderToolbar?: import("../../components/terminal/TerminalActionBar").RenderTerminalToolbar;
  target: HerdrTarget;
  current: () => unknown;
  onError: (message: string) => void;
  onOpen: (opened: HerdrOpenedWorkspace) => void;
}) {
  void _props;
  return null;
}

export function HerdrMachineSidebarControls(
  _props: import("./contracts").HerdrMachineSidebarControlsProps,
) {
  void _props;
  return null;
}

export async function resolveRemoteMachineUrl(
  ...args: [source: string, id: string]
): Promise<string | undefined> {
  void args;
  return undefined;
}

export async function resolveMachineConnection(
  ...args: [source: string, id: string]
): Promise<import("./contracts").MachineConnection | undefined> {
  void args;
  return undefined;
}

export function useRemoteMachinePins(
  _source: string,
): import("./contracts").RemoteMachinePins {
  void _source;
  return {};
}
export type {
  Machine,
  RemoteSpace,
  MachineRef,
  PaneRef,
} from "../../features/herdr/remote/api";
export const listMachines: typeof import("../../features/herdr/remote/api").listMachines =
  async () => [];
export const remoteSnapshot: typeof import("../../features/herdr/remote/api").remoteSnapshot =
  unavailable;
export const sendRemote: typeof import("../../features/herdr/remote/api").sendRemote =
  unavailable;
export const remoteViewer: typeof import("../../features/herdr/remote/api").remoteViewer =
  unavailable;
export const previewRemoteAgent: typeof import("../../features/herdr/remote/api").previewRemoteAgent =
  unavailable;
export const spawnRemote: typeof import("../../features/herdr/remote/api").spawnRemote =
  unavailable;
export const remoteUrl: typeof import("../../features/herdr/remote/navigation").remoteUrl =
  () => {
    throw new Error("Herdr is unavailable");
  };

export const onHerdrChange: typeof import("../../features/herdr/lib/herdrEvents").onHerdrChange =
  () => () => {};
