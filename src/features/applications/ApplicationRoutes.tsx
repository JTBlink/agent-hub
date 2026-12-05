import { useNavigate } from "react-router-dom";
import { workbenchModules } from "../../app/product/workbench";
import { ApplicationExecutions } from "./ApplicationExecutions";
import { ApplicationManager } from "./ApplicationManager";

export const applicationExecutionsPath = "/application-executions";

export function ApplicationManagerRoute() {
  const navigate = useNavigate();
  return (
    <ApplicationManager
      openExecutions={() => void navigate(applicationExecutionsPath)}
    />
  );
}

export function ApplicationExecutionsRoute() {
  const navigate = useNavigate();
  return (
    <ApplicationExecutions
      back={() => void navigate(workbenchModules.applications.path)}
    />
  );
}
