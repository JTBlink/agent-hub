import type { RouteObject } from "react-router-dom";
export const agentTeamRoutes: RouteObject[] = [];

export const loadWorkflowMembers = async (): Promise<
  typeof import("../../features/agent-team/workflowAdapter") | undefined
> => undefined;

export const loadWorkspaceChat:
  | typeof import("../../features/agent-team/routes").loadWorkspaceChat
  | undefined = undefined;

export const workspaceChats = null;
export const workspaceTasks = null;
