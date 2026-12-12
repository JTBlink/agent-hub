import { taskPlatforms } from "@app/platforms";
import { lazy, Suspense } from "react";
import type { RouteObject } from "react-router-dom";
import { workbenchModules } from "../../app/product/workbench";

const ContributionPage = lazy(() =>
  import("./ContributionPage").then(({ ContributionPage }) => ({
    default: ContributionPage,
  })),
);

export const contributionRoutes: RouteObject[] =
  taskPlatforms.length === 0
    ? []
    : [
        {
          path: workbenchModules.contributions.path,
          element: (
            <Suspense fallback={null}>
              <ContributionPage />
            </Suspense>
          ),
        },
      ];
