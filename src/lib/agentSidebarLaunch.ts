import {
  DEFAULT_HERDR_SESSION,
  ensureHerdrWorkspace,
  getHerdrSnapshot,
  runHerdrAction,
  startHerdrAgent,
} from "@app/herdr";
import {
  HERDR_AGENT_BLOCKED,
  HERDR_AGENT_DONE,
  HERDR_AGENT_IDLE,
  HERDR_AGENT_WORKING,
  HERDR_CORE_VERSION,
  herdrDirectoryKey,
  herdrTarget,
  isHerdrCoreTarget,
  sameHerdrPane,
  type HerdrOpenedWorkspace,
  type HerdrAttentionKind,
  type HerdrStartedAgent,
  type HerdrTarget,
} from "../integrations/herdr/contracts";
import { getErrorMessage } from "./error";
import { terminalProvider, type HerdrAgent } from "./terminalAgents";
import { submitTerminalAgentPrompt, type TerminalSession } from "./terminalApi";

const LAUNCH_SETTINGS_RECOVERY_BUSY = "AGENT_LAUNCH_SETTINGS_RECOVERY_BUSY";
const LEGACY_LAUNCH_SETTINGS_BUSY =
  "skills repository is busy: read Agent launch settings";

export interface AgentSidebarLaunchResult {
  attachment: HerdrOpenedWorkspace;
  warning: string | null;
  launchCommand?: HerdrStartedAgent["launch_command"];
}

export interface AgentSidebarTerminalSession {
  sessionId: string;
  coreTerminal?: TerminalSession["core_terminal"];
}

export interface AgentSidebarTerminalTarget {
  key: string;
  projectId: string;
  path: string;
  agent: HerdrAgent;
}

function isInstructionTarget(target: HerdrTarget) {
  return isHerdrCoreTarget(target) && target.session === DEFAULT_HERDR_SESSION;
}

interface SidebarSend {
  target: AgentSidebarTerminalTarget;
  title: string;
  prompt: string;
  nativeSessionId?: string;
  conversation?: AgentSidebarLaunchResult;
  requireExistingConversation?: boolean;
  coreRequired: string;
  conversationUnavailable: string;
  conversationNotReady: (
    state: HerdrAttentionKind | typeof HERDR_AGENT_BLOCKED | "unknown",
  ) => string;
  unconfirmed: string;
  launchSettingsBusy: string;
}

export async function sendAgentSidebarRequest(
  input: SidebarSend,
): Promise<AgentSidebarLaunchResult | void> {
  const { nativeSessionId, target, conversation, conversationUnavailable } =
    input;
  if (nativeSessionId)
    return submitTerminalAgentPrompt(nativeSessionId, input.prompt);
  const kind = terminalProvider(target.agent).coreKind;
  if (conversation) {
    const saved = conversation.attachment.target;
    if (!isInstructionTarget(saved)) throw new Error(conversationUnavailable);
    const snapshot = await getHerdrSnapshot(saved.session);
    if (snapshot.version !== HERDR_CORE_VERSION)
      throw new Error(input.coreRequired);
    const pane = snapshot.panes.find((pane) => sameHerdrPane(saved, pane));
    if (pane) {
      const expected = saved.agent_session;
      if (
        pane.agent !== kind ||
        !pane.agent_session ||
        herdrDirectoryKey(pane.cwd) !== herdrDirectoryKey(target.path) ||
        (expected &&
          JSON.stringify(expected) !== JSON.stringify(pane.agent_session))
      )
        throw new Error(conversationUnavailable);

      if (
        pane.attention_kind ||
        ![HERDR_AGENT_IDLE, HERDR_AGENT_WORKING, HERDR_AGENT_DONE].includes(
          pane.agent_status,
        )
      ) {
        const state =
          pane.attention_kind ??
          (pane.agent_status === HERDR_AGENT_BLOCKED
            ? HERDR_AGENT_BLOCKED
            : "unknown");
        throw new Error(input.conversationNotReady(state));
      }

      const attachment = {
        ...conversation.attachment,
        target: herdrTarget(saved.session, pane),
        tab_id: pane.tab_id,
      };
      try {
        await runHerdrAction(
          attachment.target,
          "continue_prompt",
          input.prompt,
        );
        return { ...conversation, attachment, warning: null };
      } catch (cause) {
        return {
          ...conversation,
          attachment,
          warning: getErrorMessage(cause, input.unconfirmed),
        };
      }
    }
    if (input.requireExistingConversation)
      throw new Error(conversationUnavailable);
  }
  return launchSidebarAgent(input, kind);
}

async function launchSidebarAgent(
  input: SidebarSend,
  kind: string,
): Promise<AgentSidebarLaunchResult> {
  const workspace = await ensureHerdrWorkspace(
    DEFAULT_HERDR_SESSION,
    input.target.projectId,
    input.target.path,
  );
  if (!isInstructionTarget(workspace.target))
    throw new Error(input.coreRequired);
  const launchedWorkspace = (target: HerdrTarget): HerdrOpenedWorkspace => ({
    project_id: workspace.project_id,
    path: workspace.path,
    target,
    title: input.title,
  });
  let attachment = workspace;
  try {
    const result = await startHerdrAgent(
      workspace.target,
      {
        kind,
        ...(input.target.agent === "claude_teams" ? { teams: true } : {}),
        name: `agent-${crypto.randomUUID().slice(0, 12)}`,
        direction: "tab",
        tab_label: input.title,
        include_launch_command: true,
        prompt: input.prompt,
      },
      (target) => {
        if (isInstructionTarget(target)) attachment = launchedWorkspace(target);
      },
    );
    if (!isInstructionTarget(result.target))
      return { attachment, warning: input.unconfirmed };
    return {
      attachment: launchedWorkspace(result.target),
      warning: result.warning,
      launchCommand: result.launch_command,
    };
  } catch (cause) {
    const warning = getErrorMessage(cause, input.unconfirmed);
    if (
      warning === LAUNCH_SETTINGS_RECOVERY_BUSY ||
      warning === LEGACY_LAUNCH_SETTINGS_BUSY
    )
      throw new Error(input.launchSettingsBusy);
    // A submitted Core request can succeed even when its response is lost.
    return { attachment, warning };
  }
}
