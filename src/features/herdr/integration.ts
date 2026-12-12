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
export { HerdrSessionProvider } from "./components/HerdrSessionProvider";
export { useHerdrProjectDirectories } from "./hooks/herdrSessionContext";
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
