import { lazy, Suspense } from "react";
import type { RouteObject } from "react-router-dom";
import { workbenchModules } from "../../app/product/workbench";

const WorkspaceChats = lazy(() => import("./MessageDirectory"));
const TaskEntry = lazy(() => import("./TaskEntry"));
export const workspaceChats = (
  <Suspense fallback={null}>
    <WorkspaceChats />
  </Suspense>
);
export const workspaceTasks = (
  <Suspense fallback={null}>
    <TaskEntry />
  </Suspense>
);

const AgentTeam = lazy(() => import("./AgentTeam"));
export const agentTeamRoutes: RouteObject[] = [
  {
    path: workbenchModules.messages.path,
    element: (
      <Suspense fallback={null}>
        <AgentTeam messages />
      </Suspense>
    ),
  },
  {
    path: workbenchModules["agent-team"].path,
    element: (
      <Suspense fallback={null}>
        <AgentTeam />
      </Suspense>
    ),
  },
];

export const loadWorkflowMembers = () => import("./workflowAdapter");

export const loadWorkspaceChat = () => import("./WorkspaceChat");
