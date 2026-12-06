import { lazy, Suspense } from "react";
import type { RouteObject } from "react-router-dom";
import { workbenchModules } from "../../app/product/workbench";

const TracesPage = lazy(async () => {
  const { TracesPage } = await import("./TracesPage");
  return { default: TracesPage };
});

export const traceRoutes: RouteObject[] = [
  {
    path: workbenchModules.traces.path,
    element: (
      <Suspense fallback={null}>
        <TracesPage />
      </Suspense>
    ),
  },
];
