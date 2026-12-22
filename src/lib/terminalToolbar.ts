import { Channel, Resource, invoke, isTauri } from "@tauri-apps/api/core";
import { getErrorMessage } from "./error";
import { DEFAULT_HERDR_SESSION } from "@app/herdr";
import type { TerminalQuickLaunch } from "./terminalApi";
import { herdrAgents } from "./terminalAgents";
import {
  notifyWorktreeFileSaved,
  type WorktreeFileScope,
} from "./worktreeFileEvents";

export interface ToolbarEntry {
  id: string;
  action: string;
  label: string;
  icon: string;
  visible: boolean;
  agent?: string;
  target?: "embedded" | "herdr";
  scheme_id?: string;
  command?: string;
  prompt?: string;
  project_id?: string;
  new_tab?: boolean;
  dedicated_tab?: boolean;
  fresh_context?: boolean;
}

export interface ToolbarPreferences {
  schema_version: 1;
  show_labels: boolean;
  entries: ToolbarEntry[];
  inherit_defaults?: boolean;
}

export interface ToolbarSnapshot {
  document: ToolbarPreferences | null;
  revision: string;
}

export interface ShortcutWorktree {
  project_id: string;
  worktree_path: string;
}

export interface ResolvedShortcut extends ToolbarEntry {
  scope?: "project" | "global";
  overridden?: boolean;
  inherited?: boolean;
  worktreeLocal?: boolean;
}

export interface ProjectShortcuts {
  revision: string;
  entries: ResolvedShortcut[];
  changes: ToolbarEntry[];
  parent_changes?: ToolbarEntry[];
  unmatched_override_ids: string[];
}

export const TOOLBAR_RECOVERY_PENDING = "USER_CONFIG_RECOVERY_PENDING";

// Only retry reads. A retry of a launch or save could repeat a user action.
const recoveryDelays = [250, 750, 1500, 3000, 5000, 10000];

export async function readToolbarWithRetry<T>(
  read: () => Promise<T>,
  current: () => boolean,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await read();
    } catch (error) {
      const message = getErrorMessage(error, "");
      if (
        message !== TOOLBAR_RECOVERY_PENDING &&
        message !== "skills repository is busy: read terminal toolbar"
      )
        throw error;
      if (!current()) throw error;
      const delay = recoveryDelays[attempt];
      if (delay === undefined) throw new Error(TOOLBAR_RECOVERY_PENDING);
      await new Promise((resolve) => setTimeout(resolve, delay));
      if (!current()) throw error;
    }
  }
}

export const readProjectShortcuts = (worktree: ShortcutWorktree) =>
  invoke<ProjectShortcuts>("terminal_project_shortcuts", { worktree });

export const PROJECT_SHORTCUTS_FILE = ".agent-hub/shortcuts.json";

export const projectShortcutFileScope = (
  projectId: string,
  worktreePath: string,
): WorktreeFileScope => ({
  projectId,
  worktreePath,
  relativePath: PROJECT_SHORTCUTS_FILE,
});

export async function watchProjectShortcuts(
  worktree: ShortcutWorktree,
  onChange: (directoryChanged: boolean) => void,
) {
  if (!isTauri()) return;
  const changes = new Channel<boolean>(onChange);
  const id = await invoke<number>("watch_terminal_project_shortcuts", {
    worktree,
    changes,
  });
  return new Resource(id);
}

export const saveProjectShortcuts = async (
  worktree: ShortcutWorktree,
  revision: string,
  changes: ToolbarEntry[],
) => {
  const saved = await invoke<ProjectShortcuts>(
    "save_terminal_project_shortcuts",
    {
      worktree,
      revision,
      changes,
    },
  );
  notifyWorktreeFileSaved(
    projectShortcutFileScope(worktree.project_id, worktree.worktree_path),
  );
  return saved;
};

export const loadTerminalToolbar = () =>
  invoke<ToolbarSnapshot>("terminal_toolbar_settings");

export const saveTerminalToolbar = (
  document: ToolbarPreferences,
  revision: string,
) =>
  invoke<ToolbarSnapshot>("save_terminal_toolbar_settings", {
    document,
    revision,
  });

export const toolbarActions = [
  { action: "split_right", icon: "split", key: "terminal.splitHorizontal" },
  { action: "paste", icon: "paste", key: "terminal.paste" },
  { action: "browser", icon: "browser", key: "terminal.newBrowser" },
  { action: "sidebar", icon: "panels", key: "terminal.herdrSidebar" },
] as const;

export const toolbarEntryLimit = 64;
export const toolbarTextLimit = 8192;

/** Both Agent launchers and saved commands belong before pane actions. */
export const isToolbarLaunch = ({ action }: ToolbarEntry) =>
  action === "agent" || action === "command" || action === "prompt";

export function shortcutScopeKey({
  inherited,
  overridden,
  worktreeLocal,
}: Pick<ResolvedShortcut, "inherited" | "overridden" | "worktreeLocal">) {
  if (inherited) return "terminalToolbar.fromProjectRoot";
  if (worktreeLocal)
    return overridden
      ? "terminalToolbar.worktreeOverride"
      : "terminalToolbar.worktreeOnly";
  return overridden
    ? "terminalToolbar.projectOverride"
    : "terminalToolbar.projectOnly";
}

/** Older desktop snapshots omit scope and expose only the original change list. */
export function groupShortcuts(
  entries: ResolvedShortcut[],
  changes: ReadonlySet<string>,
  savedIds: ReadonlySet<string>,
  worktreeChanges?: ReadonlySet<string>,
) {
  const shortcuts: ResolvedShortcut[] = [];
  const operations: ToolbarEntry[] = [];
  for (const entry of entries) {
    if (!isToolbarLaunch(entry)) {
      operations.push(entry);
      continue;
    }
    const changed = changes.has(entry.id);
    const project = entry.scope
      ? entry.scope === "project"
      : entry.project_id || changed;
    shortcuts.push(
      project
        ? {
            ...entry,
            scope: "project",
            worktreeLocal: worktreeChanges?.has(entry.id),
            overridden:
              entry.overridden ??
              (changed && (savedIds.has(entry.id) || !entry.project_id)),
          }
        : entry,
    );
  }
  return { shortcuts, operations };
}

export const isCodexGoal = (agent?: string, prompt?: string) =>
  agent === "codex" && !!prompt?.startsWith("/goal ");

export type ShortcutIntent =
  TerminalQuickLaunch | { kind: "prompt"; prompt: string };

export function terminalLaunchFor(
  entry: ToolbarEntry,
): ShortcutIntent | undefined {
  if (entry.action === "prompt" && entry.prompt?.trim())
    return { kind: "prompt", prompt: entry.prompt };
  if (entry.action === "command" && entry.command)
    return { kind: "command", command: entry.command };
  const agent = herdrAgents.find(({ id }) => id === entry.agent);
  if (entry.action !== "agent" || !agent) return undefined;
  return {
    kind: "agent",
    agent: agent.id,
    ...(entry.scheme_id ? { scheme_id: entry.scheme_id } : {}),
    ...(entry.prompt ? { prompt: entry.prompt } : {}),
    ...(entry.target === "herdr" || isCodexGoal(agent.id, entry.prompt)
      ? { core_session: DEFAULT_HERDR_SESSION }
      : {}),
  };
}

export function defaultTerminalToolbar(
  installed: readonly { id: string }[],
  includeSidebar: boolean,
): ToolbarPreferences {
  return {
    schema_version: 1,
    show_labels: true,
    entries: [
      ...installed.map(({ id }): ToolbarEntry => ({
        id,
        action: "agent",
        agent: id,
        target: "embedded",
        label: "",
        icon: "agent",
        visible: true,
      })),
      ...toolbarActions
        .filter(
          ({ action }) =>
            action !== "browser" && (action !== "sidebar" || includeSidebar),
        )
        .map(({ action, icon }) => ({
          id: action,
          action,
          icon,
          label: "",
          visible: true,
        })),
    ],
  };
}
