import { createContext, useContext } from "react";
import type { CardMenuAction } from "../../../components/CardActionMenu";

export const groupTarget = (id: string) => "group:" + id;
export const looseTarget = "ungrouped";
export const isGroup = (id: string) => id.startsWith("group:");
export interface Grouping {
  menu: (workspaceId: string) => CardMenuAction[];
  enabled: boolean;
}
export const WorkspaceGroups = createContext<Grouping | null>(null);
export const useWorkspaceGroups = () => useContext(WorkspaceGroups);
