import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { getHerdrInventory } from "@app/herdr";
import { useDefaultAgentKey } from "./useDefaultAgentKey";
import {
  agentContextText,
  type AgentSidebarEvidence,
  type AgentSidebarRequest,
} from "../lib/agentSidebarContext";
import { agentDeliveryTabTitle } from "../lib/agentDelivery";
import { enabledInstalledAgents } from "../lib/agentAvailability";
import {
  sendAgentSidebarRequest,
  type AgentSidebarLaunchResult,
} from "../lib/agentSidebarLaunch";
import { getErrorMessage } from "../lib/error";
import {
  defaultTerminalAgent,
  installedTerminalAgents,
  type HerdrAgent,
} from "../lib/terminalAgents";
import type { Project, ToolInfo } from "../lib/tauri";
import { worktreeUrl } from "../lib/worktreeApi";
import { herdrDirectoryKey } from "../integrations/herdr/contracts";

const PROMPT_LIMIT = 32 * 1024;

export function useAgentSidebarComposer(
  request: AgentSidebarRequest,
  projects: readonly Project[],
  tools: readonly ToolInfo[],
  onBusyChange: (busy: boolean) => void,
  onContextChange: (request: AgentSidebarRequest) => void,
) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const defaultAgent = useDefaultAgentKey();
  const [projectId, setProjectId] = useState<string>();
  const [agent, setAgent] = useState<HerdrAgent>();
  const [instruction, setInstruction] = useState(request.instruction ?? "");
  const [evidence, setEvidence] = useState<AgentSidebarEvidence>();
  const [contextError, setContextError] = useState("");
  const [retry, setRetry] = useState(0);
  const [includeOutput, setIncludeOutput] = useState(false);
  const [output, setOutput] = useState("");
  const [outputLoading, setOutputLoading] = useState(false);
  const [outputError, setOutputError] = useState("");
  const [core, setCore] = useState<"loading" | "ready" | "unavailable">(
    "loading",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<AgentSidebarLaunchResult | null>(null);
  const mounted = useRef(false);
  const pending = useRef(false);
  const contextGeneration = useRef(0);
  const fallback = t("common.error");
  const { loadContext } = request;

  useEffect(() => {
    let active = true;
    mounted.current = true;
    void getHerdrInventory().then(
      (inventory) => {
        if (active)
          setCore(
            "core_installed" in inventory && inventory.core_installed
              ? "ready"
              : "unavailable",
          );
      },
      () => {
        if (active) setCore("unavailable");
      },
    );
    return () => {
      active = false;
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!loadContext) return;
    let active = true;
    const generation = contextGeneration.current;
    const isCurrent = () => active && generation === contextGeneration.current;
    void Promise.resolve()
      .then(loadContext)
      .then(
        (value) => {
          if (isCurrent()) setEvidence(value);
        },
        (cause: unknown) => {
          if (isCurrent()) setContextError(getErrorMessage(cause, fallback));
        },
      );
    return () => {
      active = false;
    };
  }, [loadContext, retry, fallback]);

  const suppliedWorkspace = request.workspace;
  const suggestedProject =
    suppliedWorkspace &&
    projects.find((item) =>
      suppliedWorkspace.projectId
        ? suppliedWorkspace.projectId === item.id
        : herdrDirectoryKey(suppliedWorkspace.path) ===
          herdrDirectoryKey(item.path),
    );
  const project = projects.find(
    ({ id }) => id === (projectId ?? suggestedProject?.id),
  );
  const path =
    project &&
    (project.id === suggestedProject?.id
      ? (suppliedWorkspace?.path ?? project.path)
      : project.path);
  const agents = installedTerminalAgents(enabledInstalledAgents(tools));
  const selected =
    agents.find(({ id }) => id === agent) ??
    defaultTerminalAgent(agents, defaultAgent);
  const onAgentChange = (value: string) =>
    setAgent(agents.find(({ id }) => id === value)?.id);
  const sections = evidence?.sections ?? request.sections ?? [];
  const attachment = evidence?.attachment;
  const prompt = [
    instruction.trim(),
    agentContextText(sections),
    includeOutput && attachment && output
      ? `## ${attachment.title}\n\n${output.replace(/^/gm, "    ")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const contextLoading = !!loadContext && !evidence && !contextError;
  const promptTooLong = new TextEncoder().encode(prompt).length > PROMPT_LIMIT;
  const locked = busy || !!result?.warning;
  const canSend =
    core === "ready" &&
    !locked &&
    !contextLoading &&
    !(includeOutput && outputLoading) &&
    !promptTooLong &&
    !!project &&
    !!path &&
    !!instruction.trim() &&
    !!selected;

  const retryContext = () => {
    setContextError("");
    setRetry((value) => value + 1);
  };
  const captureContext = (next: AgentSidebarRequest) => {
    if (locked) return;
    if (!next.sections?.length && !next.loadContext) {
      toast.info(t("agentSidebar.contextUnavailable"));
      return;
    }
    if (
      next.workspace?.projectId !== suppliedWorkspace?.projectId ||
      next.workspace?.path !== suppliedWorkspace?.path
    )
      setProjectId(undefined);
    contextGeneration.current += 1;
    onContextChange(next);
    setEvidence(undefined);
    setIncludeOutput(false);
    setOutput("");
    setOutputError("");
    setOutputLoading(false);
    retryContext();
  };
  const toggleOutput = async (enabled: boolean) => {
    setIncludeOutput(enabled);
    if (!enabled || !attachment || output || outputLoading) return;
    setOutputError("");
    setOutputLoading(true);
    const generation = contextGeneration.current;
    const isCurrent = () =>
      mounted.current && generation === contextGeneration.current;
    try {
      const text = await attachment.read();
      if (!isCurrent()) return;
      if (text) setOutput(text);
      else setOutputError(t("agentSidebar.noAttachment"));
    } catch (cause) {
      if (isCurrent()) setOutputError(getErrorMessage(cause, fallback));
    } finally {
      if (isCurrent()) setOutputLoading(false);
    }
  };
  const openWorkspace = (value: AgentSidebarLaunchResult) => {
    const { attachment } = value;
    navigate(worktreeUrl(attachment.project_id, attachment.path), {
      state: {
        preserveSidebar: true,
        herdrAttachment: attachment,
        projectId: attachment.project_id,
      },
    });
  };
  const submit = async () => {
    if (!canSend || !project || !path || !selected || pending.current) return;
    pending.current = true;
    setBusy(true);
    onBusyChange(true);
    setError("");
    setResult(null);
    try {
      const value = await sendAgentSidebarRequest({
        projectId: project.id,
        path,
        agent: selected.id,
        title: agentDeliveryTabTitle({
          id: request.id,
          title: request.subject || selected.label,
        }),
        prompt,
        coreRequired: t("agentSidebar.coreRequired"),
        unconfirmed: t("agentSidebar.unconfirmed"),
      });
      if (mounted.current) {
        setResult(value);
        if (!value.warning) {
          setInstruction("");
          setIncludeOutput(false);
          toast.success(t("agentSidebar.sent"));
        }
      }
    } catch (cause) {
      if (mounted.current) setError(getErrorMessage(cause, fallback));
    } finally {
      pending.current = false;
      onBusyChange(false);
      if (mounted.current) setBusy(false);
    }
  };

  return {
    project,
    path,
    setProjectId,
    agents,
    selected,
    onAgentChange,
    instruction,
    setInstruction,
    sections,
    prompt,
    contextLoading,
    contextError,
    retryContext,
    captureContext,
    attachment,
    includeOutput,
    toggleOutput,
    output,
    outputLoading,
    outputError,
    core,
    busy,
    locked,
    canSend,
    promptTooLong,
    error,
    result,
    openWorkspace,
    submit,
  };
}
