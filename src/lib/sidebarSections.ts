import { currentTool } from "../features/toolbox/routes";

export type SidebarSection = "skills" | "agents" | "projects";

/** Every agent detail route belongs to the single global workspace section. */
export function activeSidebarSection(pathname: string): SidebarSection | null {
  if (pathname === "/my-skills") return "skills";
  if (/^\/(global|lobster)-workspace(?:\/|$)/.test(pathname)) return "agents";
  if (pathname === "/terminal" || /^\/project\//.test(pathname))
    return "projects";
  return null;
}

/** Stable built-in or independently registered feature panel ID. */
export type SidebarPanel = string;
export interface SidebarPanelRequest {
  mode?: "toggle" | "open";
  id: number;
  panel: SidebarPanel;
  view?: string;
  source?: string;
  onChange?: () => void;
}
export function activeSidebarPanel(
  pathname: string,
  workspacePanel: SidebarPanel = "projects",
): SidebarPanel | null {
  if (pathname === "/contributions") return "contributions";
  if (pathname === "/messages" || pathname === "/agents") return "agent-team";
  if (pathname === "/workflows") return "workflows";
  if (pathname === "/automation") return "automation";
  if (currentTool(pathname)) return "toolbox";
  if (pathname === "/fleet-monitor" || pathname === "/fleet-monitor/alerts")
    return "fleet-monitor";
  if (pathname.startsWith("/herdr/remote/")) return "herdr";
  if (pathname === "/terminal" || /^\/project\/[^/]+$/.test(pathname))
    return workspacePanel;
  if (activeSidebarSection(pathname) === "projects") return "projects";
  return activeSidebarSection(pathname) ? "skills" : null;
}
