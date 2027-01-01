/** Compile-time integration entry; products without Herdr never import this module. */
export const herdrEnabled = true;
export * from "./lib/herdrControlApi";
export * from "./lib/herdrToolsApi";
export * from "../../lib/terminalAgents";
export * from "./terminal/api";
export { useHerdrShortcut } from "./terminal/useHerdrShortcut";
export { useHerdrAttachment } from "./terminal/useHerdrAttachment";
export { syncCoreWorkspaceTabs } from "./terminal/syncCoreWorkspaceTabs";
export {
  coreWorkspaceTabs,
  restoreCoreWorkspaceTabs,
} from "./terminal/restoreCoreWorkspaceTabs";
export { useHerdrWorkspaceSelection } from "./hooks/useHerdrWorkspaceSelection";
export { useHerdrProjectSessions } from "./hooks/useHerdrProjectSessions";
export { HerdrTerminalTools } from "./terminal/HerdrTerminalTools";
export { SidebarHerdr } from "./components/LazySidebarHerdr";
export { HerdrIcon } from "./components/HerdrIcon";
export { HerdrStatus } from "./components/HerdrStatus";
export { AutomationHerdrFields } from "./components/AutomationHerdrFields";
export {
  herdrDeliveryAdapter,
  embeddedWorkspaceAgent,
} from "./deliveryAdapter";
export { HerdrMachineSidebarControls } from "./remote/HerdrMachineSidebarControls";
export { resolveRemoteMachineUrl } from "./remote/navigation";
export { resolveMachineConnection } from "./remote/connection";
export { useRemoteMachinePins } from "./remote/useRemoteMachinePins";
export {
  listMachines,
  remoteSnapshot,
  sendRemote,
  remoteViewer,
  previewRemoteAgent,
  spawnRemote,
  type Machine,
  type RemoteSpace,
  type MachineRef,
  type PaneRef,
} from "./remote/api";
export { remoteUrl } from "./remote/navigation";

export { onHerdrChange } from "./lib/herdrEvents";
