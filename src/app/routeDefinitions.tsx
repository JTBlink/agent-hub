import { EDITOR_PATH } from "../lib/droppedFiles";
import { featureModules } from "@app/features";
import { createRoutesFromElements, Route } from "react-router-dom";
import type { RouteObject } from "react-router-dom";
import { Layout } from "../components/Layout";
import { Dashboard } from "../views/Dashboard";
import { MySkills } from "../views/MySkills";
import { WorkspaceView } from "../views/WorkspaceView";
import {
  CODING_WORKSPACE_CONFIG,
  LOBSTER_WORKSPACE_CONFIG,
} from "../views/workspaceConfigs";
import Discover from "@app/discover";
import { Settings } from "../views/Settings";
import { FeatureConfiguration } from "../views/FeatureConfiguration";
import { featureSettingsPath } from "../lib/featureSettingsNavigation";
import { ProjectSkills } from "../views/ProjectSkills";
import { cloudSyncRoutes } from "@app/cloud-sync";
import { Help } from "../views/Help";
import { Tasks } from "../views/Tasks";
import { Git } from "../views/Git";
import { Automation } from "../views/Automation";
import {
  applicationExecutionsPath,
  volumePath,
} from "../features/toolbox/routes";
import { lazy, Suspense } from "react";
import { portsRoutes } from "@app/ports";
import { ApplicationExecutionsRoute } from "../features/applications/ApplicationRoutes";
import { ApplicationManagerRoute } from "./applicationManagerRoute";
import { agentTeamRoutes } from "@app/agent-team";
import { fleetMonitorRoutes } from "@app/fleet-monitor";
import { traceRoutes } from "@app/traces";
import { contributionRoutes } from "@app/contributions";
import { workbenchModules } from "./product/workbench";

const WorkflowPage = lazy(() => import("../features/workflows/Page"));
const Volumes = lazy(() => import("../features/toolbox/Volumes"));

/** Compose shared pages and optional host pages under the same application layout. */
export function createAppRoutes(
  extensionRoutes: readonly RouteObject[] = [],
): RouteObject[] {
  const children = createRoutesFromElements(
    <>
      <Route path={workbenchModules.dashboard.path} element={<Dashboard />} />
      <Route path="/my-skills" element={<MySkills />} />
      <Route
        path="/global-workspace"
        element={<WorkspaceView config={CODING_WORKSPACE_CONFIG} />}
      />
      <Route
        path="/global-workspace/:agentKey"
        element={<WorkspaceView config={CODING_WORKSPACE_CONFIG} />}
      />
      <Route
        path="/lobster-workspace"
        element={<WorkspaceView config={LOBSTER_WORKSPACE_CONFIG} />}
      />
      <Route
        path="/lobster-workspace/:agentKey"
        element={<WorkspaceView config={LOBSTER_WORKSPACE_CONFIG} />}
      />
      <Route path={workbenchModules.discover.path} element={<Discover />} />
      {[workbenchModules.toolbox.path, volumePath].map((path) => (
        <Route
          key={path}
          path={path}
          element={
            <Suspense fallback={null}>
              <Volumes />
            </Suspense>
          }
        />
      ))}
      <Route path="/install" element={<Discover />} />
      <Route
        path={workbenchModules.applications.path}
        element={<ApplicationManagerRoute />}
      />
      <Route
        path={applicationExecutionsPath}
        element={<ApplicationExecutionsRoute />}
      />
      <Route path={workbenchModules.tasks.path} element={<Tasks />} />
      <Route path={workbenchModules.git.path} element={<Git />} />
      <Route path={EDITOR_PATH} element={null} />
      <Route path="/terminal" element={null} />
      <Route path={workbenchModules.preview.path} element={null} />
      <Route
        path={workbenchModules.workflows.path}
        element={
          <Suspense fallback={null}>
            <WorkflowPage />
          </Suspense>
        }
      />
      <Route path={workbenchModules.automation.path} element={<Automation />} />
      <Route path="/project/:id" element={null} />
      <Route path="/project/:id/skills" element={<ProjectSkills />} />
      <Route path={workbenchModules.settings.path} element={<Settings />} />
      <Route path={featureSettingsPath} element={<FeatureConfiguration />} />
      <Route path="/help" element={<Help />} />
      <Route path="/help/:articleId" element={<Help />} />
    </>,
  );
  return [
    {
      element: <Layout />,
      children: [
        ...children,
        ...cloudSyncRoutes,
        ...portsRoutes,
        ...traceRoutes,
        ...contributionRoutes,
        ...agentTeamRoutes,
        ...fleetMonitorRoutes,
        ...featureModules.flatMap((feature) => feature.routes ?? []),
        ...extensionRoutes,
      ],
    },
  ];
}
