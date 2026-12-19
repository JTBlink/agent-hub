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
import { workbenchModules } from "../app/product/workbench";
import { workspaceStorageKey } from "./workspaceWindow";

const MAX_SIDEBAR_BINDINGS = 99;
const storageKey = () => workspaceStorageKey("agent-hub:sidebar-agents");

// The title bar can capture the route before the lazy page registers its
// richer context. Both describe the same conversation, even after a reload.
const contributionFallback = `workbench-agent:${workbenchModules.contributions.path}`;

export function sidebarConversationKey(
  requestId: string,
  projectId: string,
  path: string,
  agent: string,
) {
  const scope =
    requestId === contributionFallback ? "contributions" : requestId;
  return JSON.stringify([scope, projectId, herdrDirectoryKey(path), agent]);
}

function storedKey(key: string) {
  if (!key.startsWith(`["${contributionFallback}",`)) return key;
  try {
    const fields: unknown = JSON.parse(key);
    if (
      Array.isArray(fields) &&
      fields.length === 4 &&
      fields.every((value) => typeof value === "string")
    )
      return sidebarConversationKey(fields[0], fields[1], fields[2], fields[3]);
  } catch {
    // A malformed older key must not hide other bindings.
  }
  return key;
}

function readBindings(): Map<string, unknown> {
  const bindings = new Map<string, unknown>();
  try {
    const stored: unknown = JSON.parse(
      localStorage.getItem(storageKey()) ?? "[]",
    );
    if (Array.isArray(stored)) {
      for (const entry of stored) {
        if (Array.isArray(entry) && typeof entry[0] === "string")
          bindings.set(storedKey(entry[0]), entry[1]);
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
