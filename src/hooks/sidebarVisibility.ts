import { createContext, type ReactNode } from "react";
import type { SidebarPanelRequest } from "../lib/sidebarSections";
export const SidebarVisibilityContext = createContext<{
  workspaceEntry?: ReactNode;
  workspaceTools?: HTMLDivElement | null;
  setWorkspaceTools?: (element: HTMLDivElement | null) => void;
  resourcePanelVisible: boolean;
  setGitSidebarVisible?: (visible: boolean) => void;
  sidebarContainer?: HTMLDivElement | null;
  routeSidebarContainer?: HTMLDivElement | null;
  setRouteSidebarContainer?: (element: HTMLDivElement | null) => void;
  statusContainer?: HTMLDivElement | null;
  branchContainer?: HTMLDivElement | null;
  setResourcePanelVisible: (visible: boolean) => void;
  panelRequest?: SidebarPanelRequest | null;
  openSidebarPanel?: (
    panel: string,
    view?: string,
    options?: Pick<SidebarPanelRequest, "source" | "onChange" | "mode">,
  ) => void;
} | null>(null);

export const WorkspaceDirectoryContext = createContext<ReactNode>(null);
