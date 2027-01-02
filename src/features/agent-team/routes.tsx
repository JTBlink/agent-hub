import { lazy, Suspense } from "react";
import type { RouteObject } from "react-router-dom";
import { workbenchModules } from "../../app/product/workbench";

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
