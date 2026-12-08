import {
  DEFAULT_HERDR_SESSION,
  ensureHerdrWorkspace,
  startHerdrAgent,
} from "@app/herdr";
import {
  isHerdrCoreTarget,
  type HerdrOpenedWorkspace,
  type HerdrStartedAgent,
  type HerdrTarget,
} from "../integrations/herdr/contracts";
import { getErrorMessage } from "./error";
import type { HerdrAgent } from "./terminalAgents";

const LAUNCH_SETTINGS_RECOVERY_BUSY = "AGENT_LAUNCH_SETTINGS_RECOVERY_BUSY";
const LEGACY_LAUNCH_SETTINGS_BUSY =
  "skills repository is busy: read Agent launch settings";

export interface AgentSidebarLaunchResult {
  attachment: HerdrOpenedWorkspace;
  warning: string | null;
  launchCommand?: HerdrStartedAgent["launch_command"];
}

export async function sendAgentSidebarRequest(input: {
  projectId: string;
  path: string;
  agent: HerdrAgent;
  title: string;
  prompt: string;
  coreRequired: string;
  unconfirmed: string;
  launchSettingsBusy: string;
}): Promise<AgentSidebarLaunchResult> {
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
        kind: input.agent === "claude_teams" ? "claude" : input.agent,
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
