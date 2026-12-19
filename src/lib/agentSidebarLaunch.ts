import {
  DEFAULT_HERDR_SESSION,
  ensureHerdrWorkspace,
  getHerdrSnapshot,
  runHerdrAction,
  startHerdrAgent,
} from "@app/herdr";
import {
  HERDR_AGENT_DONE,
  HERDR_AGENT_IDLE,
  HERDR_AGENT_WORKING,
  HERDR_CORE_VERSION,
  herdrDirectoryKey,
  herdrTarget,
  isHerdrCoreTarget,
  sameHerdrPane,
  type HerdrOpenedWorkspace,
  type HerdrPane,
  type HerdrStartedAgent,
  type HerdrTarget,
} from "../integrations/herdr/contracts";
import { getErrorMessage } from "./error";
import type { HerdrAgent } from "./terminalAgents";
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

function canContinue(pane: HerdrPane, agent: string, path: string) {
  return (
    pane.agent === agent &&
    !!pane.agent_session &&
    herdrDirectoryKey(pane.cwd) === herdrDirectoryKey(path) &&
    !pane.attention_kind &&
    [HERDR_AGENT_IDLE, HERDR_AGENT_WORKING, HERDR_AGENT_DONE].includes(
      pane.agent_status,
    )
  );
}

export async function sendAgentSidebarTerminalPrompt(
  terminal: AgentSidebarTerminalSession,
  target: AgentSidebarTerminalTarget,
  prompt: string,
  notReady: string,
): Promise<AgentSidebarLaunchResult | void> {
  const identity = terminal.coreTerminal;
  if (!identity) return submitTerminalAgentPrompt(terminal.sessionId, prompt);

  const snapshot = await getHerdrSnapshot(identity.session);
  const pane = snapshot.panes.find((pane) => sameHerdrPane(identity, pane));
  const agent = target.agent === "claude_teams" ? "claude" : target.agent;
  if (
    snapshot.version !== HERDR_CORE_VERSION ||
    !pane ||
    !canContinue(pane, agent, target.path)
  )
    throw new Error(notReady);
  const current = herdrTarget(identity.session, pane);
  await runHerdrAction(current, "continue_prompt", prompt);
  return {
    attachment: {
      project_id: target.projectId,
      path: target.path,
      target: current,
      tab_id: pane.tab_id,
    },
    warning: null,
  };
}

export async function sendAgentSidebarRequest(input: {
  projectId: string;
  path: string;
  agent: HerdrAgent;
  title: string;
  prompt: string;
  conversation?: AgentSidebarLaunchResult;
  coreRequired: string;
  conversationNotReady: string;
  unconfirmed: string;
  launchSettingsBusy: string;
}): Promise<AgentSidebarLaunchResult> {
  const kind = input.agent === "claude_teams" ? "claude" : input.agent;
  const previous = input.conversation;
  if (previous) {
    const { target: saved, path } = previous.attachment;
    const snapshot = await getHerdrSnapshot(saved.session);
    if (snapshot.version !== HERDR_CORE_VERSION)
      throw new Error(input.coreRequired);
    const pane = snapshot.panes.find((pane) => sameHerdrPane(saved, pane));
    if (pane) {
      if (
        !canContinue(pane, kind, path) ||
        (saved.agent_session &&
          JSON.stringify(saved.agent_session) !==
            JSON.stringify(pane.agent_session))
      ) {
        throw new Error(input.conversationNotReady);
      }

      const target = herdrTarget(saved.session, pane);
      const attachment = {
        ...previous.attachment,
        target,
        tab_id: pane.tab_id,
      };
      try {
        await runHerdrAction(target, "continue_prompt", input.prompt);
        return { ...previous, attachment, warning: null };
      } catch (cause) {
        return {
          ...previous,
          attachment,
          warning: getErrorMessage(cause, input.unconfirmed),
        };
      }
    }
  }

  const workspace = await ensureHerdrWorkspace(
    DEFAULT_HERDR_SESSION,
    input.projectId,
    input.path,
  );
  if (!isHerdrCoreTarget(workspace.target)) throw new Error(input.coreRequired);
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
        ...(input.agent === "claude_teams" ? { teams: true } : {}),
        name: `agent-${crypto.randomUUID().slice(0, 12)}`,
        direction: "tab",
        tab_label: input.title,
        include_launch_command: true,
        prompt: input.prompt,
      },
      (target) => {
        attachment = launchedWorkspace(target);
      },
    );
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
