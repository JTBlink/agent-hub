import { agentTeamRoutes } from "@app/agent-team";
import { useTranslation } from "react-i18next";
import { useMemo } from "react";
import { repairPlan } from "../loop-agent/repair";
import { useNavigate } from "react-router-dom";
import { Workbench } from "./Workbench";
import { desktop } from "./desktop";

export default function WorkflowPage() {
  const navigate = useNavigate();
  const { t } = useTranslation(undefined, { keyPrefix: "loopAgentRecipe" });
  const templates = useMemo(() => [repairPlan(t)], [t]);
  return (
    <Workbench
      templates={agentTeamRoutes.length ? templates : undefined}
      membersEnabled={!!agentTeamRoutes.length}
      port={desktop}
      visit={(path) => navigate(path)}
    />
  );
}
