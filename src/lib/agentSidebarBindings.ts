import {
  herdrDirectoryKey,
  isHerdrCoreTarget,
  parseHerdrNavigation,
} from "../integrations/herdr/contracts";
import type {
  AgentSidebarLaunchResult,
  AgentSidebarTerminalTarget,
} from "./agentSidebarLaunch";
import { DEFAULT_HERDR_SESSION } from "@app/herdr";
import { workspaceStorageKey } from "./workspaceWindow";

const MAX_SIDEBAR_BINDINGS = 99;
const storageKey = () => workspaceStorageKey("agent-hub:sidebar-agents");

function readBindings(): Map<string, unknown> {
  const bindings = new Map<string, unknown>();
  try {
    const stored: unknown = JSON.parse(
      localStorage.getItem(storageKey()) ?? "[]",
    );
    if (Array.isArray(stored)) {
      for (const entry of stored) {
        if (Array.isArray(entry) && typeof entry[0] === "string")
          bindings.set(entry[0], entry[1]);
      }
    }
  } catch {
    // Storage is optional. Live conversations remain in the window controller.
  }
  return bindings;
}

/** An explicit send must still verify this locator against the live Core snapshot. */
export function readSidebarBinding(
  destination: AgentSidebarTerminalTarget,
): AgentSidebarLaunchResult | undefined {
  const attachment = parseHerdrNavigation({
    herdrAttachment: readBindings().get(destination.key),
  });
  if (
    !attachment ||
    !isHerdrCoreTarget(attachment.target) ||
    attachment.target.session !== DEFAULT_HERDR_SESSION ||
    attachment.project_id !== destination.projectId ||
    herdrDirectoryKey(attachment.path) !== herdrDirectoryKey(destination.path)
  )
    return;
  return { attachment, warning: null };
}

export function saveSidebarBinding(
  key: string,
  result: AgentSidebarLaunchResult,
) {
  const { project_id, path, target } = result.attachment;
  if (result.warning || !isHerdrCoreTarget(target)) return;
  const bindings = readBindings();
  bindings.delete(key);
  bindings.set(key, { project_id, path, target });
  try {
    localStorage.setItem(
      storageKey(),
      JSON.stringify([...bindings].slice(-MAX_SIDEBAR_BINDINGS)),
    );
  } catch {
    // A storage failure must never turn a confirmed send into a retry.
  }
}
