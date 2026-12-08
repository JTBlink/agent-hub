import { invoke } from "@tauri-apps/api/core";
import {
  ClipboardPaste,
  Code2,
  Columns2,
  GitMerge,
  Globe,
  PanelLeft,
  Terminal,
  Trash2,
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
];

export const toolbarEntryLimit = 64;
export const toolbarTextLimit = 8192;

/** Both Agent launchers and saved commands belong before pane actions. */
export const isToolbarLaunch = ({ action }: ToolbarEntry) =>
  action === "agent" || action === "command";

export function terminalToolbarPresets(
  agents: readonly { id: string }[],
  localized: {
    finishLabel: string;
    finishPrompt: string;
    cacheLabel: string;
    cachePrompt: string;
  },
): ToolbarEntry[] {
  const agent =
    agents.find(({ id }) => id === "codex")?.id ?? agents[0]?.id ?? "codex";
  const preset = (
    id: string,
    icon: string,
    label: string,
    prompt: string,
  ): ToolbarEntry => ({
    id,
    icon,
    label,
    prompt,
    action: "agent",
    agent,
    target: "embedded",
    visible: true,
  });
  return [
    preset(
      "preset-worktree-finish",
      "merge",
      localized.finishLabel,
      localized.finishPrompt,
    ),
    preset(
      "preset-build-cache",
      "cleanup",
      localized.cacheLabel,
      localized.cachePrompt,
    ),
  ];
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
