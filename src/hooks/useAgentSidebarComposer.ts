import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { getHerdrInventory } from "@app/herdr";
import { useActiveWorkspace } from "./useActiveWorkspace";
import { cachedProjectWorktrees } from "./useProjectWorktrees";
import { useDefaultAgentKey } from "./useDefaultAgentKey";
import { useAgentSidebarImages } from "./useAgentSidebarImages";
import type { ActiveCheckout } from "./useWorkspaceFiles";
import {
  agentContextText,
  agentSidebarTarget,
  type AgentContextSection,
  type AgentSidebarEvidence,
  type AgentSidebarRequest,
} from "../lib/agentSidebarContext";
import {
  readSidebarBinding,
  saveSidebarBinding,
} from "../lib/agentSidebarBindings";
import { agentDeliveryTabTitle } from "../lib/agentDelivery";
import { enabledInstalledAgents } from "../lib/agentAvailability";
import {
  sendAgentSidebarRequest,
  sendAgentSidebarTerminalPrompt,
  type AgentSidebarLaunchResult,
  type AgentSidebarTerminalSession,
} from "../lib/agentSidebarLaunch";
import { getErrorMessage } from "../lib/error";
import {
  defaultTerminalAgent,
  installedTerminalAgents,
  type HerdrAgent,
} from "../lib/terminalAgents";
import type { Project, ToolInfo } from "../lib/tauri";
import { herdrDirectoryKey } from "../integrations/herdr/contracts";

const PROMPT_LIMIT = 32 * 1024;

export interface AgentSidebarNote {
  id: string;
  title: string;
  text: string;
}

export function useAgentSidebarComposer(
  request: AgentSidebarRequest,
  projects: readonly Project[],
  tools: readonly ToolInfo[],
  visible: boolean,
  onBusyChange: (busy: boolean) => void,
  onContextChange: (request: AgentSidebarRequest) => void,
  conversations?: Map<string, AgentSidebarLaunchResult>,
) {
  const { t } = useTranslation();
  const activeWorkspace = useActiveWorkspace(projects);
  const defaultAgent = useDefaultAgentKey(visible);
  const [selectedWorkspace, setSelectedWorkspace] =
    useState<ActiveCheckout | null>();
  const [agent, setAgent] = useState<HerdrAgent>();
  const [instruction, setInstruction] = useState(request.instruction ?? "");
  const [notes, setNotes] = useState<AgentSidebarNote[]>([]);
  const [evidence, setEvidence] = useState<AgentSidebarEvidence>();
  const [removedSections, setRemovedSections] = useState<readonly string[]>([]);
  const [attachmentRemoved, setAttachmentRemoved] = useState(false);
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
  const [delivery, setDelivery] = useState<{
    key: string;
    result: AgentSidebarLaunchResult;
  }>();
  const mounted = useRef(false);
  const pending = useRef(false);
  const contextGeneration = useRef(0);
  const attachmentGeneration = useRef(0);
  const announceCapture = useRef(false);
  const fallback = t("common.error");
  const capturedMessage = t("agentSidebar.contextCaptured");
  const unavailableMessage = t("agentSidebar.contextUnavailable");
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
          if (!isCurrent()) return;
          setEvidence(value);
          if (announceCapture.current) {
            announceCapture.current = false;
            if (value.sections.length || value.attachment)
              toast.success(capturedMessage);
            else toast.info(unavailableMessage);
          }
        },
        (cause: unknown) => {
          if (isCurrent()) setContextError(getErrorMessage(cause, fallback));
        },
      );
    return () => {
      active = false;
    };
  }, [loadContext, retry, fallback, capturedMessage, unavailableMessage]);

  const workspace =
    selectedWorkspace !== undefined
      ? selectedWorkspace
      : agentSidebarTarget(
          request.workspace,
          projects,
          activeWorkspace,
          cachedProjectWorktrees,
        );
  const project = projects.find(({ id }) => id === workspace?.projectId);
  const path = project && workspace?.worktreePath;
  const selectProject = (id: string) => {
    const project = projects.find((item) => item.id === id);
    setSelectedWorkspace(
      (project &&
        agentSidebarTarget(
          { projectId: id, path: project.path },
          projects,
          activeWorkspace,
        )) ??
        null,
    );
  };
  const agents = installedTerminalAgents(enabledInstalledAgents(tools));
  const selected =
    agents.find(({ id }) => id === agent) ??
    defaultTerminalAgent(agents, defaultAgent);
  const terminalTarget =
    project && path && selected
      ? {
          key: JSON.stringify([
            request.id,
            project.id,
            herdrDirectoryKey(path),
            selected.id,
          ]),
          projectId: project.id,
          path,
          agent: selected.id,
        }
      : undefined;
  const result = terminalTarget
    ? delivery?.key === terminalTarget.key
      ? delivery.result
      : conversations?.get(terminalTarget.key)
    : undefined;
  const onAgentChange = (value: string) =>
    setAgent(agents.find(({ id }) => id === value)?.id);
  const sections: AgentContextSection[] = [
    ...(evidence?.sections ?? request.sections ?? []).filter(
      ({ id }) => !removedSections.includes(id),
    ),
    ...notes.map(({ id, title, text }) => ({
      id,
      title,
      items: [{ id, text }],
    })),
  ];
  const attachment = attachmentRemoved ? undefined : evidence?.attachment;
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
  const images = useAgentSidebarImages(locked);
  const canCompose =
    !locked &&
    !contextLoading &&
    !images.loading &&
    !(includeOutput && outputLoading) &&
    !promptTooLong &&
    !!terminalTarget &&
    (!!instruction.trim() || images.items.length > 0);

  const retryContext = () => {
    setContextError("");
    setRetry((value) => value + 1);
  };
  const resetOutput = () => {
    attachmentGeneration.current += 1;
    setIncludeOutput(false);
    setOutput("");
    setOutputError("");
    setOutputLoading(false);
  };
  const resetContextEvidence = () => {
    contextGeneration.current += 1;
    announceCapture.current = false;
    setEvidence(undefined);
    setContextError("");
    setRemovedSections([]);
    setAttachmentRemoved(false);
    resetOutput();
  };
  const captureContext = (next: AgentSidebarRequest | null) => {
    if (locked) return;
    if (!next || (!next.sections?.length && !next.loadContext)) {
      toast.info(unavailableMessage);
      return;
    }
    resetContextEvidence();
    // A manual target belongs to the previous object; a request bound to
    // another repository starts from that repository again.
    const bound = agentSidebarTarget(
      next.workspace,
      projects,
      {},
      cachedProjectWorktrees,
    );
    if (bound && bound.projectId !== selectedWorkspace?.projectId)
      setSelectedWorkspace(undefined);
    onContextChange(next);
    if (next.loadContext) {
      announceCapture.current = true;
      setRetry((value) => value + 1);
    } else {
      toast.success(capturedMessage);
    }
  };
  const clearAttachedContext = () => {
    resetContextEvidence();
    setNotes([]);
    onContextChange({
      ...request,
      subject: undefined,
      sections: undefined,
      loadContext: undefined,
    });
  };
  const clearContext = () => {
    if (locked || images.pending.current) return;
    clearAttachedContext();
    images.clear();
  };
  const removeSection = (id: string) => {
    if (locked) return;
    if (notes.some((note) => note.id === id))
      setNotes((current) => current.filter((note) => note.id !== id));
    else setRemovedSections((current) => [...current, id]);
  };
  const saveNote = (note: AgentSidebarNote) => {
    if (locked) return;
    setNotes((current) =>
      current.some(({ id }) => id === note.id)
        ? current.map((item) => (item.id === note.id ? note : item))
        : [...current, note],
    );
  };
  const removeAttachment = () => {
    if (locked) return;
    setAttachmentRemoved(true);
    resetOutput();
  };
  const toggleOutput = async (enabled: boolean) => {
    setIncludeOutput(enabled);
    if (!enabled || !attachment || output || outputLoading) return;
    setOutputError("");
    setOutputLoading(true);
    const generation = attachmentGeneration.current;
    const isCurrent = () =>
      mounted.current && generation === attachmentGeneration.current;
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
  const submit = async (terminal?: AgentSidebarTerminalSession) => {
    if (
      !canCompose ||
      !terminalTarget ||
      (!terminal && core !== "ready") ||
      pending.current ||
      images.pending.current
    )
      return;
    pending.current = true;
    setBusy(true);
    onBusyChange(true);
    setError("");
    const { key, projectId, path, agent } = terminalTarget;
    const conversationNotReady = t("agentSidebar.conversationNotReady");
    try {
      const deliveryPrompt = await images.preparePrompt(prompt);
      let result: AgentSidebarLaunchResult | void;
      if (terminal) {
        result = await sendAgentSidebarTerminalPrompt(
          terminal,
          terminalTarget,
          deliveryPrompt,
          conversationNotReady,
        );
      } else {
        const conversation =
          conversations?.get(key) ?? readSidebarBinding(terminalTarget);
        // Keep the original terminal reachable if the live Agent needs attention.
        if (conversation && mounted.current)
          setDelivery({ key, result: conversation });
        result = await sendAgentSidebarRequest({
          projectId,
          path,
          agent,
          title: agentDeliveryTabTitle({
            id: request.id,
            title: request.subject || selected?.label || agent,
          }),
          prompt: deliveryPrompt,
          coreRequired: t("agentSidebar.coreRequired"),
          conversation,
          conversationNotReady,
          unconfirmed: t("agentSidebar.unconfirmed"),
          launchSettingsBusy: t("agentSidebar.launchSettingsBusy"),
        });
      }
      if (result) {
        if (!result.warning) {
          conversations?.set(key, result);
          saveSidebarBinding(key, result);
        }
        if (mounted.current) setDelivery({ key, result });
        if (result.warning) return;
      }
      if (mounted.current) {
        setInstruction("");
        clearAttachedContext();
        images.clear();
        toast.success(t("agentSidebar.sent"));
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
    selectProject,
    agents,
    selected,
    onAgentChange,
    instruction,
    setInstruction,
    sections,
    notes,
    saveNote,
    prompt,
    contextLoading,
    contextError,
    retryContext,
    captureContext,
    clearContext,
    removeSection,
    removeAttachment,
    attachment,
    includeOutput,
    toggleOutput,
    output,
    outputLoading,
    outputError,
    core,
    busy,
    locked,
    canCompose,
    promptTooLong,
    error,
    result,
    images,
    terminalTarget,
    submit,
  };
}
