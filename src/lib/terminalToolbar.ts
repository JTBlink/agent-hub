import { invoke } from "@tauri-apps/api/core";
import { DEFAULT_HERDR_SESSION } from "@app/herdr";
import type { TerminalQuickLaunch } from "./terminalApi";
import { herdrAgents } from "./terminalAgents";
import {
  ClipboardPaste,
  Code2,
  Columns2,
  Download,
  FileText,
  FolderOpen,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  Globe,
  Package,
  PanelLeft,
  Play,
  RefreshCw,
  Search,
  Settings,
  Square,
  Terminal,
  TestTube,
  Trash2,
  Wrench,
  Zap,
} from "lucide-react";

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

export const toolbarIcons = [
  { id: "terminal", Icon: Terminal },
  { id: "code", Icon: Code2 },
  { id: "split", Icon: Columns2 },
  { id: "paste", Icon: ClipboardPaste },
  { id: "browser", Icon: Globe },
  { id: "panels", Icon: PanelLeft },
  { id: "spark", Icon: Zap },
  { id: "merge", Icon: GitMerge },
  { id: "cleanup", Icon: Trash2 },
  { id: "folder", Icon: FolderOpen },
  { id: "file", Icon: FileText },
  { id: "branch", Icon: GitBranch },
  { id: "commit", Icon: GitCommitHorizontal },
  { id: "search", Icon: Search },
  { id: "settings", Icon: Settings },
  { id: "play", Icon: Play },
  { id: "stop", Icon: Square },
  { id: "tools", Icon: Wrench },
  { id: "package", Icon: Package },
  { id: "download", Icon: Download },
  { id: "refresh", Icon: RefreshCw },
  { id: "test", Icon: TestTube },
];

export const toolbarEntryLimit = 64;
export const toolbarTextLimit = 8192;

/** Both Agent launchers and saved commands belong before pane actions. */
export const isToolbarLaunch = ({ action }: ToolbarEntry) =>
  action === "agent" || action === "command";

export function terminalLaunchFor(
  entry: ToolbarEntry,
): TerminalQuickLaunch | undefined {
  if (entry.action === "command" && entry.command)
    return { kind: "command", command: entry.command };
  const agent = herdrAgents.find(({ id }) => id === entry.agent);
  if (entry.action !== "agent" || !agent) return undefined;
  return {
    kind: "agent",
    agent: agent.id,
    ...(entry.scheme_id ? { scheme_id: entry.scheme_id } : {}),
    ...(entry.prompt ? { prompt: entry.prompt } : {}),
    ...(entry.target === "herdr"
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
