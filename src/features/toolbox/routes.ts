import { modules } from "../../../products/workbench.json";

export const volumePath = modules.toolbox.path + "/volumes";
export const applicationExecutionsPath = "/application-executions";

/** Share one selection between the activity bar, tool list and deep links. */
export function currentTool(pathname: string) {
  switch (pathname) {
    case modules.toolbox.path:
    case volumePath:
      return volumePath;
    case modules.ports.path:
      return modules.ports.path;
    case modules.applications.path:
    case applicationExecutionsPath:
      return modules.applications.path;
    default:
      return null;
  }
}
