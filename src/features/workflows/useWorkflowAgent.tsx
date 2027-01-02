import { useContext, useEffect, useState } from "react";
import { MessageSquareText } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  AgentSidebarContext,
  useAgentContextSource,
} from "../../hooks/useAgentSidebar";
import {
  agentPageRequest,
  type AgentSidebarRequest,
} from "../../lib/agentSidebarContext";
import { workflowApi } from "../../lib/tauri";
import { workspaceWindowLabel } from "../../lib/workspaceWindow";
import { nextStep, type Flow, type Run, type Step } from "./engine";

export function useWorkflowAgent(
  page: string,
  flow: Flow | undefined,
  step: Step | undefined,
  dirty: boolean,
  revision: number | undefined,
  run?: Run,
) {
  const { t } = useTranslation(undefined, { keyPrefix: "workflows" });
  const sidebar = useContext(AgentSidebarContext);
  const [cli, setCli] = useState<string>();
  const enabled = !!sidebar;
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void workflowApi.cliPath().then(
      (path) => {
        if (active) setCli(path);
      },
      () => {
        if (active) setCli("");
      },
    );
    return () => {
      active = false;
    };
  }, [enabled]);
  function read(): AgentSidebarRequest {
    const title = t("title") + " · " + t(page);
    if (page !== "studio" || run)
      return agentPageRequest({
        id: "workflow:" + (run?.id ?? page),
        title,
        fields: run
          ? [
              { label: t("name"), value: run.plan.name },
              {
                label: t("stepName"),
                value: run.plan.steps.find((s) => s.id === run.node)?.name,
              },
              { label: t("runs"), value: t(run.status) },
            ]
          : page === "versions"
            ? [
                { label: t("name"), value: flow?.draft.name },
                { label: t("versions"), value: flow?.versions.length },
              ]
            : [],
      });
    const plan = flow?.draft;
    const guide =
      cli &&
      t("guide", { cli: JSON.stringify(cli), window: workspaceWindowLabel() });
    const request = agentPageRequest({
      id: "workbench-agent:/workflows",
      title,
      fields: [
        { label: t("name"), value: plan?.name ?? t("new") },
        { label: t("draft"), value: dirty ? t("dirty") : undefined },
        { label: t("revision"), value: revision },
        {
          label: t("stepName"),
          value: step && [step.name, t(step.kind), step.id].join(" · "),
        },
        { label: t("then"), value: plan && step && nextStep(plan, step)?.name },
        {
          label: t("ifNo"),
          value:
            plan && step?.kind === "condition"
              ? nextStep(plan, step, false)?.name
              : undefined,
        },
        { label: t("design"), value: guide || t("cliUnavailable") },
      ],
    });
    if (guide)
      request.terminalGuide = { label: t("insertGuide"), prompt: guide };
    return request;
  }
  useAgentContextSource(read);
  if (!sidebar) return null;
  return (
    <button
      type="button"
      className="app-button-secondary"
      disabled={sidebar.busy || !cli}
      title={cli === "" ? t("cliUnavailable") : t("designHint")}
      onClick={(event) =>
        sidebar.openContext(
          { ...read(), openTerminal: true },
          event.currentTarget,
        )
      }
    >
      <MessageSquareText size={15} />
      {t("design")}
    </button>
  );
}
