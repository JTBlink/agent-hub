import { invoke } from "@tauri-apps/api/core";
import {
  herdrEnabled,
  ensureHerdrWorkspace,
  getHerdrSnapshot,
  startHerdrAgent,
  type HerdrOpenedWorkspace,
} from "@app/herdr";
import {
  herdrTarget,
  isHerdrCoreTarget,
  type HerdrStartedAgent,
} from "../integrations/herdr/contracts";
import { getErrorMessage } from "./error";
import { taskAgentRunState, type TaskAgentRunScope } from "./taskAgentRun";

export interface TaskLaunchInput {
  projectId: string;
  path: string;
  session: string;
  kind: string;
  name: string;
  tabLabel: string;
  scope?: TaskAgentRunScope;
  prompt: string;
}
export interface TaskLaunchResult {
  attachment: HerdrOpenedWorkspace | null;
  native?: {
    id: string;
    backend: string;
    phase: string;
    exit_code: number | null;
  };
  warning: string | null;
  launchCommand?: HerdrStartedAgent["launch_command"];
  alreadyRunning?: true;
}

const activeLaunches = new Set<string>();

export function reserveTaskLaunch(key: string): (() => void) | undefined {
  if (activeLaunches.has(key)) return;
  activeLaunches.add(key);
  return () => activeLaunches.delete(key);
}

/** After Agent startup is submitted, uncertain outcomes return an inspection target. */
export async function launchTaskAgent(
  input: TaskLaunchInput,
  onCreated?: () => void,
): Promise<TaskLaunchResult> {
  const native = await invoke<{
    receipt: NonNullable<TaskLaunchResult["native"]>;
    warning: string | null;
  } | null>("task_native_agent_launch", {
    projectId: input.projectId,
    path: input.path,
    kind: input.kind,
    prompt: input.prompt,
  });
  if (native)
    return {
      attachment: null,
      native: native.receipt,
      warning: native.warning,
    };
  if (!herdrEnabled)
    throw new Error("Native Agent startup did not return a receipt");
  const workspace = input.session
    ? await ensureHerdrWorkspace(input.session, input.projectId, input.path)
    : await invoke<HerdrOpenedWorkspace>("task_prepare_herdr_workspace", {
        projectId: input.projectId,
        path: input.path,
      });
  const scope = input.scope;
  if (scope && isHerdrCoreTarget(workspace.target)) {
    const snapshot = await getHerdrSnapshot(workspace.target.session);
    const active = snapshot.agents.find((pane) =>
      taskAgentRunState(pane, scope),
    );
    if (active) {
      return {
        attachment: {
          ...workspace,
          path: active.cwd ?? workspace.path,
          target: herdrTarget(workspace.target.session, active),
        },
        alreadyRunning: true,
        warning: null,
      };
    }
  }
  let attachment = workspace;
  try {
    const result = await startHerdrAgent(
      workspace.target,
      {
        kind: input.kind,
        name: input.name,
        tab_label: input.tabLabel,
        direction: "right",
        prompt: input.prompt,
        include_launch_command: true,
      },
      (target) => {
        attachment = { ...workspace, target };
        onCreated?.();
      },
    );
    // The launch result is already tied to the created terminal. An additional
    // layout lookup can race tab registration or an unrelated workspace switch.
    return {
      attachment: { ...workspace, target: result.target },
      warning: result.warning,
      launchCommand: result.launch_command,
    };
  } catch (error) {
    return {
      attachment,
      warning: getErrorMessage(error, "Herdr startup could not be confirmed"),
    };
  }
}
