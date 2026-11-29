import { lazy, Suspense } from "react";
import type { RouteObject } from "react-router-dom";
import { workbenchModules } from "../../app/product/workbench";

const PortManagementPage = lazy(() => import("./PortManagementPage"));

export const portsRoutes: RouteObject[] = [
  {
    path: workbenchModules.ports.path,
    element: (
      <Suspense fallback={null}>
        <PortManagementPage />
      </Suspense>
    ),
  },
];
